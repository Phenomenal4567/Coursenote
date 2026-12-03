import { useEffect, useState } from 'react'
import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import PushPreferences from '../components/PushPreferences'
import { campusFetch,useCampus } from '../lib/campus-client'
import { formatLagosDateTime } from '../lib/agenda'

type Item = {id:string;title:string;body:string;path:string;kind:string;is_read:boolean;publish_at:string}
export default function Notifications() {
  const [page,setPage] = useState(0)
  const {data,error,reload} = useCampus<{unread:number;items:Item[];more:boolean}>('/api/campus/inbox?page='+page)
  const [problem,setProblem] = useState('')
  useEffect(()=>{
    const onPush=(event:MessageEvent)=>{if(event.data?.type==='CAMPUS_INBOX_CHANGED')reload()}
    navigator.serviceWorker?.addEventListener('message',onPush)
    return ()=>navigator.serviceWorker?.removeEventListener('message',onPush)
  },[reload])
  useEffect(()=>{if(data && 'setAppBadge' in navigator) navigator.setAppBadge(data.unread).catch(()=>{})},[data])
  async function mark(id?:string) {
    setProblem('')
    try {await campusFetch('/api/campus/inbox',id?{id}:{all:true});reload();window.dispatchEvent(new Event('campus:inbox'))}
    catch {setProblem('Could not update your read status.')}
  }
  return <CampusLayout title="Notifications"><div className="campus-grid"><section className="campus-panel"><h2>Inbox{data ? ' · '+data.unread+' unread':''}</h2>
    {(error||problem) && <p role="alert">{error||problem}</p>}
    {!data && !error && <p>Loading notifications…</p>}
    {data && data.unread>0 && <button onClick={()=>mark()}>Mark all as read</button>}
    {data && data.items.length===0 && <p>Your campus updates and administrator replies will appear here.</p>}
    {data?.items.map(item=><article key={item.id}><small>{item.kind} · {formatLagosDateTime(item.publish_at,false)}{!item.is_read?' · Unread':''}</small><h3>{item.title}</h3>
      <p>{item.body}</p><div className="campus-actions">{item.path!=='/notifications' && <Link href={item.path} onClick={()=>{if(!item.is_read)void mark(item.id)}}>Open update</Link>}
      {!item.is_read && <button onClick={()=>mark(item.id)}>Mark as read</button>}</div></article>)}
    <div className="campus-actions">{page>0 && <button onClick={()=>setPage(p=>p-1)}>Previous</button>}{data?.more && <button onClick={()=>setPage(p=>p+1)}>Next</button>}</div>
    </section><PushPreferences/></div></CampusLayout>
}
