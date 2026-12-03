import {useCampus} from '../lib/campus-client'
type Target=Record<string,string>
type Row={id:string;name:string;university_id?:string;college_id?:string;department_id?:string}
type Catalog={universities:Row[];colleges:Row[];departments:Row[];programmes:Row[];levels:{level:string;programme_id:string}[]}
export default function AudienceFields({value,onChange}:{value:Target;onChange:(v:Target)=>void}){
  const {data,error}=useCampus<Catalog>('/api/academics')
  const fields=[['university_id','University',data?.universities],['college_id','College',data?.colleges.filter(c=>c.university_id===value.university_id)],
    ['department_id','Department',data?.departments.filter(d=>d.college_id===value.college_id)],['programme_id','Programme',data?.programmes.filter(p=>p.department_id===value.department_id)]] as const
  return <fieldset><legend>Audience</legend>{error && <p role="alert">{error}</p>}{fields.map(([key,label,rows],i)=><label key={key}>{label}<select value={value[key]||''} onChange={e=>{
    const next={...value};for(const [child] of fields.slice(i)) delete next[child];if(e.target.value)next[key]=e.target.value;onChange(next)
  }}><option value="">All</option>{rows?.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>)}
  <label>Academic level<select value={value.level||''} onChange={e=>onChange({...value,level:e.target.value})}><option value="">All</option>{Array.from(new Set(data?.levels.map(l=>l.level))).sort().map(l=><option key={l}>{l}</option>)}</select></label></fieldset>
}
