import {campusRoute,database,expectValue,field,audience,settings} from '../../../lib/campus-api'
import {categories,taskKinds} from '../../../lib/campus-content'
import {supabaseAdmin} from '../../../lib/supabase'

export default campusRoute(['GET','POST'],async(req,res)=>{
  const sb=supabaseAdmin()
  if(req.method==='GET'){
    const tables=['campus_profiles','courses','verified_downloads','agenda_items','campus_campaigns','campus_requests','campus_posts','campus_polls','campus_push_subscriptions']
    const counts=await Promise.all(tables.map(async table=>{
      const {count,error}=await sb.from(table).select('*',{count:'exact',head:true})
      return [table,error?null:count]
    }))
    const [config,campaigns,audit,courses,metrics]=await Promise.all([settings(),sb.from('campus_campaigns').select('*').order('created_at',{ascending:false}).then(database),
      sb.from('campus_audit').select('*').order('id',{ascending:false}).limit(30).then(database),
      sb.from('courses').select('id,title,category,visible,archived,featured,protected,publish_at,audience').order('created_at',{ascending:false}).limit(500).then(database),
      sb.rpc('campus_ad_summary').then(database)])
    return res.json({counts:Object.fromEntries(counts),config,campaigns,audit,courses,metrics})
  }
  const {action,id}=req.body
  if(action==='settings'){
    const booleans=['ads','legacy_ad','retain_grants','voice','discussions','polls','posting','comments','moderate','maintenance']
    const change:Record<string,unknown>={}
    for(const key of booleans) if(typeof req.body[key]==='boolean')change[key]=req.body[key]
    for(const key of ['upload_mb','hourly_limit']) if(key in req.body){
      const n=Number(req.body[key]);expectValue(Number.isInteger(n)&&n>=1&&n<=(key==='upload_mb'?3:100),'Invalid limit.');change[key]=n
    }
    for(const key of ['voice_opens','voice_closes']) if(key in req.body) change[key]=req.body[key]||null
    if(typeof req.body.support==='string') change.support=req.body.support.trim().slice(0,300)
    database(await sb.from('campus_settings').update(change).eq('id',1))
  }else if(action==='material'){
    expectValue(categories.includes(req.body.category),'Choose a category.')
    const target=audience(req.body.audience)
    expectValue(!Object.keys(target).length || target.university_id,'Choose a university for targeted material.')
    database(await sb.from('courses').update({category:req.body.category,audience:target,archived:req.body.archived===true,featured:req.body.featured===true,
      protected:req.body.protected===true,visible:req.body.visible===true,publish_at:req.body.publish_at||new Date().toISOString()}).eq('id',id))
  }else if(action==='campaign'){
    const {tasks,duration_minutes}=req.body
    expectValue(Array.isArray(tasks)&&tasks.length>=1&&tasks.length<=20,'Add one to twenty tasks.')
    const clean=tasks.map(t=>{
      expectValue(t && taskKinds.includes(t.kind),'Unknown task type.')
      const text=field(t.text,1200,'task instructions');let url=''
      if(['visit','download'].includes(t.kind)){url=field(t.url,2048,'task link');expectValue(/^https:\/\//i.test(url)||/^\/api\/campus\/campaign-image\?id=[a-f0-9-]+$/.test(url),'Use an HTTPS link or campaign image.')}
      return {kind:t.kind,text,url}
    })
    const duration=Number(duration_minutes);expectValue(Number.isInteger(duration)&&duration>=1&&duration<=525600,'Invalid duration.')
    const row={title:field(req.body.title,120,'title'),instructions:String(req.body.instructions||'').slice(0,1200),tasks:clean,duration_minutes:duration,
      audience:audience(req.body.audience),starts_at:req.body.starts_at||null,ends_at:req.body.ends_at||null,enabled:req.body.enabled===true,archived:req.body.archived===true}
    database(id?await sb.from('campus_campaigns').update(row).eq('id',id):await sb.from('campus_campaigns').insert(row))
  }else throw new Error('Unknown action')
  res.json({ok:true})
},true)
