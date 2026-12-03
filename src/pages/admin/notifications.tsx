import { FormEvent, useRef,useState } from 'react'
import CampusLayout from '../../components/CampusLayout'
import AudienceGroups from '../../components/AudienceGroups'
import { adminPage,type Audience } from '../../lib/campus-api'
import { campusFetch,useCampus } from '../../lib/campus-client'
import { formatLagosDateTime,lagosInputToISO } from '../../lib/agenda'
import { noticeTypes } from '../../lib/notice-types'

export const getServerSideProps=adminPage
const defaults={title:'',body:'',kind:noticeTypes[0] as string,path:'/notifications',icon:'',publish_at:'',device_id:''}
type History={id:string;kind:string;title:string;publish_at:string;expanded_at:string|null}
type Stats={notice_id:string;accepted:number;failed:number;remaining:number;attempts:number;read_count:number;last_failure:number|null}
export default function NotificationCentre() {
  const {data,error,reload}=useCampus<{items:History[];stats:Stats[];subscriptions:number;configured:boolean}>('/api/admin/notifications')
  const [form,setForm]=useState(defaults)
  const [audiences,setAudiences]=useState<Audience[]>([])
  const [preview,setPreview]=useState(false)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const request=useRef('')
  function edit(key:keyof typeof defaults,value:string){setForm(f=>({...f,[key]:value}));setPreview(false);request.current=''}
  const summary=form.device_id?'One anonymous device':audiences.length?audiences.map(g=>Object.values(g).filter(Boolean).join(' / ')).join(' or '):'Everyone'
  async function submit(e:FormEvent){
    e.preventDefault()
    if(!preview){setPreview(true);return}
    setBusy(true);setMessage('')
    try{
      request.current ||= crypto.randomUUID()
      await campusFetch('/api/admin/notifications',{...form,publish_at:lagosInputToISO(form.publish_at),audiences,requestId:request.current})
      setMessage(form.publish_at?'Notification scheduled.':'Notification published.');setForm(defaults);setAudiences([]);setPreview(false);request.current='';reload()
    }catch(e){setMessage(e instanceof Error?e.message:'Could not publish.')}
    finally{setBusy(false)}
  }
  async function dispatch(){
    setBusy(true)
    try{const result=await campusFetch<{configured:boolean;attempted:number}>('/api/admin/dispatch',{});setMessage(result.configured?'Dispatch attempted for '+result.attempted+' subscriptions.':'Configure VAPID credentials to enable push.');reload()}
    catch(e){setMessage(e instanceof Error?e.message:'Dispatch failed.')}
    finally{setBusy(false)}
  }
  return <CampusLayout admin title="Notification centre"><p>{data?.subscriptions??'…'} subscribed devices. Times use Africa/Lagos.</p>
    {data&&!data.configured&&<p role="status">The inbox is available. Configure VAPID credentials to enable push.</p>}
    {(error||message)&&<p role="status">{message||error}</p>}
    <div className="campus-grid"><section className="campus-panel"><h2>Compose notification</h2>
    <form onSubmit={submit}><label>Type<select value={form.kind} onChange={e=>edit('kind',e.target.value)}>{noticeTypes.map(type=><option key={type}>{type}</option>)}</select></label>
    <label>Title<input value={form.title} required maxLength={160} onChange={e=>edit('title',e.target.value)}/></label>
    <label>Message<textarea value={form.body} required maxLength={1000} onChange={e=>edit('body',e.target.value)}/></label>
    <label>Campus destination<input value={form.path} onChange={e=>edit('path',e.target.value)}/></label>
    <label>Notification icon<select value={form.icon} onChange={e=>edit('icon',e.target.value)}><option value="">Default Campus icon</option><option value="/branding/campus/icon-512.png">Large Campus icon</option></select></label>
    <label>Publish at (WAT, optional)<input type="datetime-local" value={form.publish_at} onChange={e=>edit('publish_at',e.target.value)}/></label>
    <AudienceGroups value={audiences} onChange={a=>{setAudiences(a);setPreview(false);request.current=''}}/>
    {!audiences.length && <label>Individual anonymous device reference (optional)<input value={form.device_id} onChange={e=>edit('device_id',e.target.value)} pattern="[a-f0-9]{64}"/></label>}
    {preview && <section><h3>{form.title}</h3><p>{form.body}</p><strong>Audience</strong><p>{summary}</p><p>{form.publish_at?formatLagosDateTime(lagosInputToISO(form.publish_at)):'Publish immediately'}</p></section>}
    <button type="submit" disabled={busy}>{preview?'Confirm and publish':'Preview notification'}</button></form></section>
    <section className="campus-panel"><h2>Recent dispatches</h2><p>Accepted counts show push service acceptance. Read counts come from the student inbox and opened alerts.</p>
    <button disabled={busy||!data?.configured} onClick={dispatch}>Process pending deliveries</button>
    {data?.items.length===0&&<p>No notifications yet.</p>}{data?.items.map(item=>{
      const s=data.stats.find(row=>row.notice_id===item.id)
      return <article key={item.id}><small>{item.kind} · {formatLagosDateTime(item.publish_at,false)}</small><h3>{item.title}</h3>
        <p>{new Date(item.publish_at)>new Date()?'Scheduled':item.expanded_at?'Processed':'Queued'}</p>
        <p>{s?.attempts||0} attempts · {s?.accepted||0} accepted · {s?.remaining||0} pending · {s?.failed||0} failed · {s?.read_count||0} read</p>
        {s?.last_failure!=null && <p>Provider result {s.last_failure||'network error'}</p>}</article>
    })}</section></div></CampusLayout>
}
