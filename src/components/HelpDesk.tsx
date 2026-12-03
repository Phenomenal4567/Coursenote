import {useState,useEffect} from 'react'
import {useRouter} from 'next/router'
import {campusFetch,useCampus} from '../lib/campus-client'
import {requestCategories,requestStates} from '../lib/campus-content'

export default function HelpDesk({admin=false}:{admin?:boolean}){
  const router=useRouter(),base='/api/campus/help?admin='+(admin?'1':'0')
  const [id,select]=useState(''),[page,setPage]=useState(0),[q,search]=useState(''),[status,filter]=useState('')
  const [category,choose]=useState(requestCategories[0]),[subject,title]=useState(''),[body,write]=useState(''),[note,inform]=useState(''),[file,attach]=useState<File|null>(null),[busy,working]=useState(false)
  useEffect(()=>{if(typeof router.query.id==='string') select(router.query.id);if(typeof router.query.subject==='string') title(router.query.subject.slice(0,180))},[router.query.id,router.query.subject])
  const list=useCampus<any>(base+'&page='+page+'&q='+encodeURIComponent(q)+'&status='+encodeURIComponent(status))
  const detail=useCampus<any>(base+(id?'&id='+id:''))
  const current=detail.data?.thread?.id===id?detail.data:null
  async function send(e:React.FormEvent){
    e.preventDefault();working(true);inform('')
    try{
      const result=await campusFetch(base,{action:id?'reply':'create',id,category,subject,body})
      select(result.id);write('');title('');list.reload();detail.reload()
      if(file){
        const messageId=result.messageId||(await campusFetch(base+'&id='+result.id)).messages[0].id
        const fd=new FormData();fd.append('file',file)
        const r=await fetch('/api/campus/help-file?admin='+(admin?'1':'0')+'&id='+messageId,{method:'POST',body:fd})
        if(!r.ok)throw new Error('Message saved. The attachment could not be uploaded.')
        attach(null);detail.reload()
      }
      inform('Message saved.')
    }catch(err){inform((err as Error).message)}finally{working(false)}
  }
  async function update(s:string,c:string){try{
    if(s==='archived'&&!confirm('Archive this request?'))return
    await campusFetch(base,{id,action:'update',status:s,category:c});detail.reload();list.reload()
  }catch(err){inform((err as Error).message)}}
  return <><p>{admin?'Review private student conversations and respond from this inbox.':'Only this browser and campus administrators can read your conversations. Keep this browser’s site data to return to your requests.'}</p>
   <div className="campus-grid"><section className="campus-panel"><h2>{admin?'Student requests':'My requests'}</h2>
   <label>Find requests<input value={q} onChange={e=>{search(e.target.value);setPage(0)}}/></label><label>Status<select value={status} onChange={e=>{filter(e.target.value);setPage(0)}}><option value="">All statuses</option>{requestStates.map(s=><option key={s}>{s}</option>)}</select></label>
   {list.error&&<p role="alert">{list.error}</p>}{list.data?.items.map((r:any)=><article key={r.id}><button onClick={()=>{select(r.id);write('');attach(null);inform('')}}>#{r.reference} · {r.subject}</button><p>{r.category} · {r.status}</p></article>)}
   {list.data?.items.length===0&&<p>No requests found.</p>}<div className="campus-actions">{page>0&&<button onClick={()=>setPage(page-1)}>Previous</button>}{list.data?.items.length===30&&<button onClick={()=>setPage(page+1)}>Next</button>}
   {!admin&&id&&<button onClick={()=>{select('');write('');attach(null);inform('')}}>New request</button>}</div></section>
   <section className="campus-panel"><h2>{id?(current?'#'+current.thread.reference+' · '+current.thread.subject:'Request conversation'):admin?'Select a request':'New request'}</h2>{detail.error&&<p role="alert">{detail.error}</p>}
   {current&&<><p>{current.thread.category} · {current.thread.status}</p>{admin&&<fieldset><legend>Manage request</legend><label>Status<select value={current.thread.status} onChange={e=>update(e.target.value,current.thread.category)}>{requestStates.map(s=><option key={s}>{s}</option>)}</select></label><label>Category<select value={current.thread.category} onChange={e=>update(current.thread.status,e.target.value)}>{requestCategories.map(s=><option key={s}>{s}</option>)}</select></label></fieldset>}
   {current.messages.map((m:any)=><article className="campus-row" key={m.id}><strong>{m.staff?'Campus administrator':'Student'}</strong><p className="campus-thread">{m.body}</p>{m.campus_attachments.map((a:any)=><a href={'/api/campus/help-file?admin='+(admin?'1':'0')+'&id='+a.id} key={a.id}>{a.name}</a>)}</article>)}</>}
   {((!id&&!admin)||(current&&!['closed','archived'].includes(current.thread.status)))&&<form onSubmit={send}>{!id&&<><label>Category<select value={category} onChange={e=>choose(e.target.value)}>{requestCategories.map(c=><option key={c}>{c}</option>)}</select></label><label>Subject<input required maxLength={180} value={subject} onChange={e=>title(e.target.value)}/></label></>}
   <label>Message<textarea required maxLength={4000} value={body} onChange={e=>write(e.target.value)}/></label><label>Optional PDF or image<input key={id} type="file" accept="application/pdf,image/png,image/jpeg" onChange={e=>attach(e.target.files?.[0]||null)}/></label><button disabled={busy} type="submit">{busy?'Saving…':id?'Send reply':'Submit request'}</button></form>}
   <p role="status">{note}</p></section></div></>
}
