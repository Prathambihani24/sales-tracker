import React, {useEffect, useRef, useState} from 'react';
import {parseMetaCsv} from './meta-csv.js';
import './campaign.css';

const stages = ['New','Hot','Cold','Pipeline','Converted'];
const monthNow = () => new Date().toLocaleDateString('en-CA',{year:'numeric',month:'2-digit',timeZone:'Asia/Kolkata'}).slice(0,7);
const rupees = value => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(value/100);
const date = value => new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
const iso = value => value ? new Date(value+'+05:30').toISOString() : null;
const local = value => value ? new Date(Date.parse(value)+19800000).toISOString().slice(0,16) : '';
const form = e => {e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget));};
function Options({values}) { return values.map(value => <option key={value}>{value}</option>); }
function Meeting({demo, name, host}) {
  return <div className="crm-demo"><strong>{name}</strong><span>{date(demo.when)} IST</span><span>{host}</span><a href={demo.url} target="_blank" rel="noopener noreferrer">Join demo</a></div>;
}

export default function CampaignWorkspace({api,user,data,view,setView,refreshField,onOffline}) {
  const admin = user.role === 'admin';
  const [online,setOnline] = useState([]), [campaigns,setCampaigns] = useState([]);
  const [source,setSource] = useState('All'), [city,setCity] = useState(''), [campaign,setCampaign] = useState('');
  const [assignee,setAssignee] = useState(''), [status,setStatus] = useState(''), [month,setMonth] = useState(monthNow);
  const [checked,setChecked] = useState([]), [selected,setSelected] = useState(null), [importing,setImporting] = useState(false);
  const [preview,setPreview] = useState(null), [manual,setManual] = useState(false), [error,setError] = useState(''), [notice,setNotice] = useState(''), [busy,setBusy] = useState(false), [loaded,setLoaded] = useState(false);
  const drawer = useRef(null);
  const current = online.find(lead=>lead._id===selected);
  const team = data.team.filter(person=>person.active && person.role==='sales');
  const personName = id => id === user.id ? (user.name || user.email) : data.team.find(person=>person._id===id)?.name || (id ? 'Assigned' : 'Unassigned');
  const campaignName = id => campaigns.find(item=>item._id===id)?.name || '—';
  async function refresh() {
    const [leads,groups] = await Promise.all([api.request('/meta-leads'),api.request('/campaigns')]);
    setOnline(leads);setCampaigns(groups);setLoaded(true);
  }
  async function run(action) {
    setBusy(true);setError('');setNotice('');
    try { await action(); } catch (err) { setError(err.message || 'Could not complete the action'); }
    finally { setBusy(false); }
  }
  async function save(path, method, payload) { const result=await api.request(path,method,payload); await refresh(); return result; }
  useEffect(()=>{run(refresh);},[api,user.id]);
  useEffect(()=>{ if (current && !drawer.current?.open) drawer.current?.showModal(); },[current]);
  function resetFilters() {setSource('All');setCity('');setCampaign('');setAssignee('');setStatus('');setChecked([]);}
  function browse(filters={}) {
    resetFilters();setSource(filters.source || 'All');setCampaign(filters.campaign || '');setAssignee(filters.assignee || '');setView('leads');
  }
  const all = [...online.map(x=>({...x,source:'Meta'})), ...data.salons.map(x=>({...x,source:'Offline',status:'Field lead'}))];
  const visible = all.filter(x=>(source==='All'||x.source===source)&&(!city||x.city===city)&&(!campaign||x.campaignId===campaign)&&(!assignee||(assignee==='unassigned'?!x.assignedTo:x.assignedTo===assignee))&&(!status||x.status===status));
  const checkedVisible = visible.filter(lead=>checked.includes(lead._id));
  const upcoming = online.flatMap(lead=>lead.demos.filter(d=>d.status==='Scheduled'&&d.when>=new Date().toISOString()).map(d=>({lead,d}))).sort((a,b)=>a.d.when.localeCompare(b.d.when));
  const now = new Date().toISOString();
  const overdue = online.filter(x=>x.followupAt && x.followupAt < now && x.status!=='Converted');
  const fieldOverdue = data.followups.filter(x=>x.dueAt && x.dueAt < now).length;
  const monthly = campaigns.filter(x=>!month||x.month===month).map(group=>{
    const leads = online.filter(lead=>lead.campaignId===group._id);
    return {group, leads, converted:leads.filter(lead=>lead.status==='Converted').length};
  });
  const mostLeads = [...monthly].sort((a,b)=>b.leads.length-a.leads.length)[0];
  const mostConversions = [...monthly].sort((a,b)=>b.converted-a.converted)[0];
  const assigneeOptions = <><option value="">Unassigned</option>{team.map(person=><option key={person._id} value={person._id}>{person.name || person.email}</option>)}</>;
  const campaignOptions = <><option value="">Choose campaign</option>{campaigns.map(x=><option key={x._id} value={x._id}>{x.name} · {x.month}</option>)}</>;

  return <div className="crm">
    {error && <p className="live-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!loaded && !error && <p>Loading leads and campaigns…</p>}
    {error && !loaded && <button disabled={busy} onClick={()=>run(refresh)}>Retry</button>}
    {view==='overview' && <>
      <section><h2>Sales overview</h2><div className="crm-cards">
        {admin && <button onClick={()=>browse({assignee:'unassigned'})}><strong>{all.filter(x=>!x.assignedTo).length}</strong>Unassigned leads</button>}
        <button onClick={()=>setView('followups')}><strong>{overdue.length+fieldOverdue}</strong>Overdue follow-ups</button>
        <button onClick={()=>setView('demos')}><strong>{upcoming.length}</strong>Upcoming demos</button>
        <button onClick={()=>browse()}><strong>{all.length}</strong>{admin?'All leads':'My leads'}</button>
      </div></section>
      <section><h2>Upcoming demos</h2>{upcoming.length ? upcoming.slice(0,4).map(({lead,d})=><Meeting key={d.id} demo={d} name={lead.name} host={personName(d.hostId)}/>) : <p>No upcoming demos.</p>}</section>
    </>}
    {view==='demos' && <section><h2>Upcoming demos</h2>{upcoming.length ? upcoming.map(({lead,d})=><Meeting key={d.id} demo={d} name={lead.name} host={personName(d.hostId)}/>) : <p>No upcoming demos.</p>}</section>}
    {(view==='followups'||view==='field') && <section><h2>Meta follow-ups</h2>{online.filter(x=>x.followupAt&&x.status!=='Converted').sort((a,b)=>a.followupAt.localeCompare(b.followupAt)).map(x=><article key={x._id}><button onClick={()=>setSelected(x._id)}>{x.name}</button> {date(x.followupAt)} IST · {x.followupNote || 'Follow up'}{x.followupAt<now?' · Overdue':''}</article>)}{!online.some(x=>x.followupAt&&x.status!=='Converted')&&<p>No open Meta follow-ups.</p>}</section>}
    {view==='campaigns' && admin && <section><h2>Campaigns / Meta</h2>
      <label>Campaign month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
      <div className="crm-cards">
        <button disabled={!mostLeads?.leads.length} onClick={()=>browse({source:'Meta',campaign:mostLeads.group._id})}><strong>{mostLeads?.leads.length || 0}</strong>Most leads · {mostLeads?.leads.length ? mostLeads.group.name : '—'}</button>
        <button disabled={!mostConversions?.converted} onClick={()=>browse({source:'Meta',campaign:mostConversions.group._id})}><strong>{mostConversions?.converted || 0}</strong>Most conversions · {mostConversions?.converted ? mostConversions.group.name : '—'}</button>
      </div>
      <details><summary>Create campaign</summary><form onSubmit={e=>{const x=form(e);run(async()=>{await save('/campaigns','POST',{name:x.name,month:x.month,spendPaise:Math.round(Number(x.spend)*100)});setMonth(x.month);setNotice('Campaign created.');});}}><label>Name<input name="name" required maxLength="200"/></label><label>Month<input name="month" type="month" defaultValue={month} required/></label><label>Ad spend (₹)<input name="spend" type="number" step="0.01" min="0" required/></label><button disabled={busy}>Create campaign</button></form></details>
      <div className="crm-scroll"><table><thead><tr>{['Campaign','Spend','Leads','Hot','Cold','Pipeline','Converted','Conversion','Revenue','ROAS','After ad spend'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{campaigns.filter(x=>!month||x.month===month).map(group=>{
        const leads=online.filter(x=>x.campaignId===group._id), count=s=>leads.filter(x=>x.status===s).length;
        const converted=count('Converted'), revenue=leads.reduce((sum,x)=>sum+x.revenuePaise,0);
        return <tr key={group._id}><th scope="row"><button className="crm-link" onClick={()=>browse({source:'Meta',campaign:group._id})}>{group.name}</button></th><td>{rupees(group.spendPaise)}<details><summary>Edit spend</summary><form onSubmit={e=>{const x=form(e);run(()=>save('/campaigns/'+group._id,'PATCH',{spendPaise:Math.round(Number(x.spend)*100)}));}}><label>New spend (₹)<input name="spend" type="number" min="0" step="0.01" required defaultValue={group.spendPaise/100}/></label><button disabled={busy}>Save</button></form></details></td><td>{leads.length}</td><td>{count('Hot')}</td><td>{count('Cold')}</td><td>{count('Pipeline')}</td><td>{converted}</td><td>{leads.length?(100*converted/leads.length).toFixed(1)+'%':'—'}</td><td>{rupees(revenue)}</td><td>{group.spendPaise?(revenue/group.spendPaise).toFixed(2)+'×':'—'}</td><td>{rupees(revenue-group.spendPaise)}</td></tr>;
      })}</tbody></table></div>{loaded&&!campaigns.some(x=>!month||x.month===month)&&<p>No campaigns for this month.</p>}
    </section>}
    {view==='leads' && <section><div className="crm-heading"><h2>{admin?'Leads':'My leads'}</h2>{admin&&<div><button onClick={()=>{setImporting(!importing);setPreview(null);setManual(false);}}>Import Meta CSV</button><button onClick={()=>{setManual(!manual);setImporting(false);setPreview(null);}}>Add Meta lead</button></div>}</div>
      {admin&&(importing||manual)&&<form className="crm-import" onSubmit={e=>{
        const x=form(e);
        run(async()=>{
          if(importing&&x.file.size>512000)throw new Error('CSV must be under 500 KB.');
          const rows=importing?parseMetaCsv(await x.file.text()).map(row=>({...row,platform:row.platform||x.platform})):[{name:x.name,email:x.email,phone:x.phone,city:x.city,role:x.role,platform:x.platform,wantsDemo:x.wantsDemo}];
          const payload={campaignId:x.campaignId,assignedTo:x.assignedTo||null,rows};
          const results=await api.request('/meta-leads/import','POST',{...payload,preview:true});
          setPreview({payload,results});
        });
      }}>
        <label>Campaign<select name="campaignId" required defaultValue={campaign}>{campaignOptions}</select></label><label>{importing?'Platform if absent in CSV':'Platform'}<select name="platform"><Options values={['Instagram','Facebook']}/></select></label><label>Assign to<select name="assignedTo">{assigneeOptions}</select></label>
        {importing?<label>Meta lead sheet<input name="file" type="file" accept=".csv,text/csv" required/><small>Supported columns include full_name, email, phone_number, city, platform, role and wants_demo.</small></label>:<>{['name','email','phone','city','role'].map(k=><label key={k}>{k}<input name={k} required={k==='name'} type={k==='email'?'email':'text'}/></label>)}<label>Wants demo<select name="wantsDemo"><Options values={['Unknown','Yes','No']}/></select></label></>}
        <button disabled={busy}>Preview {importing?'import':'lead'}</button>
      </form>}
      {preview&&(importing||manual)&&<div className="crm-import"><h3>Import preview</h3><div className="crm-scroll"><table><thead><tr><th>Name</th><th>Platform</th><th>Result</th></tr></thead><tbody>{preview.results.map(r=><tr key={r.index}><td>{preview.payload.rows[r.index].name||'Missing name'}</td><td>{preview.payload.rows[r.index].platform}</td><td>{r.status}{r.reason?' · '+r.reason:''}</td></tr>)}</tbody></table></div><button disabled={busy||!preview.results.some(r=>r.status==='Ready')} onClick={()=>run(async()=>{
        const results=await save('/meta-leads/import','POST',{...preview.payload,preview:false});
        setNotice(results.filter(r=>r.status==='Imported').length+' imported. '+results.filter(r=>r.status!=='Imported').length+' skipped.');
        setPreview(null);setImporting(false);setManual(false);browse({source:'Meta',campaign:preview.payload.campaignId});
      })}>Confirm import</button></div>}
      <div className="crm-filters">{['All','Meta','Offline'].map(x=><button key={x} aria-pressed={source===x} onClick={()=>{setSource(x);setChecked([]);if(x==='Offline')setCampaign('');}}>{x==='All'?'All leads':x}</button>)}<label>City<select value={city} onChange={e=>{setCity(e.target.value);setChecked([]);}}><option value="">All cities</option><Options values={[...new Set(all.map(x=>x.city).filter(Boolean))].sort()}/></select></label>
      <label>Campaign<select value={campaign} onChange={e=>{setCampaign(e.target.value);setChecked([]);if(e.target.value)setSource('Meta');}}><option value="">All campaigns</option>{campaigns.map(x=><option key={x._id} value={x._id}>{x.name}</option>)}</select></label>
      {admin&&<label>Assignee<select value={assignee} onChange={e=>{setAssignee(e.target.value);setChecked([]);}}><option value="">All assignees</option><option value="unassigned">Unassigned</option>{team.map(x=><option key={x._id} value={x._id}>{x.name||x.email}</option>)}</select></label>}
      <label>Status<select value={status} onChange={e=>{setStatus(e.target.value);setChecked([]);}}><option value="">All statuses</option><Options values={[...stages,'Field lead']}/></select></label><button onClick={resetFilters}>Clear filters</button></div>
      {admin&&checkedVisible.length>0&&<form className="crm-selection" onSubmit={e=>{const x=form(e);run(async()=>{
        const met=checkedVisible.filter(l=>l.source==='Meta'), offline=checkedVisible.filter(l=>l.source==='Offline');
        if (offline.length&&!x.assignedTo) throw new Error('Choose a salesperson when assigning offline salons.');
        let updated=0;
        if(met.length) updated+=(await api.request('/meta-leads/assign','POST',{ids:met.map(l=>l._id),assignedTo:x.assignedTo||null})).updated;
        const results=await Promise.allSettled(offline.map(l=>api.request('/salons/'+l._id+'/assignment','PATCH',{assignedTo:x.assignedTo})));
        updated+=results.filter(r=>r.status==='fulfilled').length;
        await Promise.all([refresh(),refreshField()]);setChecked([]);
        const failures=results.filter(r=>r.status==='rejected');
        setNotice(updated+' updated.'+(failures.length?' '+failures.length+' could not be reassigned. '+failures[0].reason.message:''));
      });}}><strong>{checkedVisible.length} selected</strong><label>Assign to<select name="assignedTo">{assigneeOptions}</select></label><button disabled={busy}>Assign selected</button></form>}
      <div className="crm-scroll"><table><thead><tr>{admin&&<th><input type="checkbox" aria-label="Select all visible leads" checked={visible.length>0&&checkedVisible.length===visible.length} onChange={e=>setChecked(e.target.checked?visible.map(x=>x._id):[])}/></th>}{['Lead','Source','Campaign','City','Assignee','Status'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{visible.map(x=><tr key={x._id}>{admin&&<td><input type="checkbox" aria-label={'Select '+x.name} checked={checked.includes(x._id)} onChange={e=>setChecked(e.target.checked?[...checked,x._id]:checked.filter(id=>id!==x._id))}/></td>}<th scope="row"><button className="crm-link" onClick={()=>x.source==='Meta'?setSelected(x._id):onOffline(x)}>{x.name}</button></th><td>{x.source}{x.platform?' · '+x.platform:''}</td><td>{campaignName(x.campaignId)}</td><td>{x.city||'—'}</td><td>{personName(x.assignedTo)}</td><td>{x.status}</td></tr>)}</tbody></table></div>
      {loaded&&!visible.length&&<p>No leads match these filters.</p>}
    </section>}
    {current&&<dialog className="crm-drawer" ref={drawer} onCancel={()=>setSelected(null)} aria-labelledby="lead-title"><button onClick={()=>setSelected(null)}>Close lead details</button><h2 id="lead-title">{current.name}</h2>{error&&<p className="live-error" role="alert">{error}</p>}
      <p>Meta · {current.platform} · {campaignName(current.campaignId)} · {current.city||'City not recorded'}</p>
      <p>{current.role||'Role not recorded'} · {current.email||'No email'} · {current.phone||'No phone'}</p>
      <p>Demo requested: {current.wantsDemo} · Assigned to {personName(current.assignedTo)}</p>
      {admin&&<form onSubmit={e=>{const x=form(e);run(()=>save('/meta-leads/assign','POST',{ids:[current._id],assignedTo:x.assignedTo||null}));}}><label>Assignee<select name="assignedTo" defaultValue={current.assignedTo||''}>{assigneeOptions}</select></label><button disabled={busy}>Save assignee</button></form>}
      <form key={current._id} onSubmit={e=>{const x=form(e);run(async()=>{await save('/meta-leads/'+current._id,'PATCH',{status:x.status,revenuePaise:Math.round(Number(x.revenue)*100),followupAt:iso(x.followupAt),followupNote:x.followupNote});setNotice('Lead updated.');});}}>
        <label>Status<select name="status" defaultValue={current.status}><Options values={stages}/></select></label><label>Revenue for converted lead (₹)<input name="revenue" type="number" min="0" step="0.01" defaultValue={current.revenuePaise/100}/></label><label>Next follow-up (IST)<input type="datetime-local" name="followupAt" defaultValue={local(current.followupAt)}/></label><label>Next action<input name="followupNote" maxLength="200" defaultValue={current.followupNote}/></label><button disabled={busy}>Save lead</button>
      </form>
      <h3>Demo history</h3>{[...current.demos].sort((a,b)=>b.when.localeCompare(a.when)).map(d=><article key={d.id}><p>{date(d.when)} IST · {d.status} · {personName(d.hostId)}</p>{d.status==='Scheduled'&&<><a href={d.url} target="_blank" rel="noopener noreferrer">Join demo</a>{['Completed','Cancelled'].map(status=><button disabled={busy} key={status} onClick={()=>run(()=>save('/meta-leads/'+current._id+'/demos/'+d.id,'PATCH',{status}))}>{status==='Completed'?'Mark complete':'Cancel demo'}</button>)}</>}</article>)}
      <form onSubmit={e=>{const element=e.currentTarget,x=form(e);run(async()=>{await save('/meta-leads/'+current._id+'/demos','POST',{when:iso(x.when),url:x.url,...(current.assignedTo&&admin?{hostId:current.assignedTo}:{})});element.reset();});}}><label>Demo date and time (IST)<input name="when" type="datetime-local" required/></label><label>Meeting link<input name="url" type="url" placeholder="https://…" required/></label><button disabled={busy}>Schedule demo</button></form>
    </dialog>}
  </div>;
}
