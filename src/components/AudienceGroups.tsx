import { useState } from 'react'
import { useCampus } from '../lib/campus-client'
import type { Audience } from '../lib/campus-api'

type Entry={id:string;name:string;university_id?:string;college_id?:string;department_id?:string}
type Catalog={universities:Entry[];colleges:Entry[];departments:Entry[];programmes:Entry[];levels:{programme_id:string;level:string}[]}
export default function AudienceGroups({value,onChange}:{value:Audience[];onChange:(next:Audience[])=>void}) {
  const {data,error}=useCampus<Catalog>('/api/academics')
  const [message,setMessage]=useState('')
  function replace(i:number,group:Audience) {onChange(value.map((item,n)=>n===i?group:item))}
  const names:Record<string,string>={}
  if(data)for(const entry of [...data.universities,...data.colleges,...data.departments,...data.programmes])names[entry.id]=entry.name
  return <fieldset><legend>Audience</legend><p>{value.length?'Anyone matching one of these groups.':'Everyone on campus.'}</p>
    {error && <p role="alert">{error}</p>}
    {value.map((g,i)=>{
      const universities=data?.universities||[]
      const colleges=(data?.colleges||[]).filter(item=>item.university_id===g.university_id)
      const departments=(data?.departments||[]).filter(item=>item.college_id===g.college_id)
      const programmes=(data?.programmes||[]).filter(item=>item.department_id===g.department_id)
      const levels=[...new Set((data?.levels||[]).filter(item=>!g.programme_id||item.programme_id===g.programme_id).map(item=>item.level))].sort()
      return <div className="campus-row" key={i}><h3>Group {i+1}</h3>
        <label>University<select required value={g.university_id||''} onChange={e=>replace(i,{university_id:e.target.value})}>
          <option value="">Choose university</option>{universities.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>College<select value={g.college_id||''} onChange={e=>replace(i,{university_id:g.university_id,college_id:e.target.value})}>
          <option value="">All colleges</option>{colleges.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Department<select value={g.department_id||''} onChange={e=>replace(i,{university_id:g.university_id,college_id:g.college_id,department_id:e.target.value})}>
          <option value="">All departments</option>{departments.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Programme<select value={g.programme_id||''} onChange={e=>replace(i,{...g,programme_id:e.target.value,level:''})}>
          <option value="">All programmes</option>{programmes.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Level<select value={g.level||''} onChange={e=>replace(i,{...g,level:e.target.value})}>
          <option value="">All levels</option>{levels.map(x=><option key={x}>{x}</option>)}</select></label>
        <button type="button" onClick={()=>onChange(value.filter((_,n)=>n!==i))}>Remove group</button>
      </div>})}
    <button type="button" disabled={!data || value.length>=12} onClick={()=>{
      if(!data?.universities.length){setMessage('Add a university in academic administration first.');return}
      onChange([...value,{university_id:data.universities[0].id}])
    }}>Add academic group</button>
    {message && <p role="status">{message}</p>}
  </fieldset>
}
