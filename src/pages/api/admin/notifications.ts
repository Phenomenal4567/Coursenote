import { campusRoute,database,expectValue,field } from '../../../lib/campus-api'
import { supabaseAdmin } from '../../../lib/supabase'
import { dateValue,groups } from '../../../lib/agenda-publication'
import { dispatchAfterSave, localDestination, pushChannel, vapidDetails } from '../../../lib/push-notifications'
import { noticeTypes } from '../../../lib/notice-types'

export default campusRoute(['GET','POST'],async(req,res)=>{
  const sb=supabaseAdmin()
  const channel=pushChannel()
  if(req.method==='GET'){
    const [notices,stats,count]=await Promise.all([
      sb.from('campus_notices').select('id,kind,title,publish_at,expanded_at,device_id,audiences').eq('channel',channel).order('publish_at',{ascending:false}).limit(100),
      sb.rpc('campus_delivery_stats',{p_channel:channel}),
      sb.from('campus_push_subscriptions').select('id',{head:true,count:'exact'}).eq('channel',channel),
    ])
    database(count)
    return res.json({items:database(notices),stats:database(stats),subscriptions:count.count,configured:Boolean(vapidDetails())})
  }
  const b=req.body||{}
  expectValue(noticeTypes.some(type=>type===b.kind),'Choose a notification type.')
  expectValue(typeof b.requestId==='string' && /^[0-9a-f-]{36}$/i.test(b.requestId),'Invalid notification reference.')
  const device=b.device_id ? field(b.device_id,64,'anonymous device reference'):null
  const audiences=groups(b.audiences)
  expectValue(!device || /^[a-f0-9]{64}$/.test(device) && !audiences.length,'Choose either a device or academic groups.')
  if(device){
    const result=await sb.from('campus_profiles').select('id').eq('id',device).maybeSingle()
    expectValue(database(result),'Unknown device profile.')
  }
  const icon=b.icon||null
  expectValue(!icon || ['/branding/campus/icon-192.png','/branding/campus/icon-512.png'].includes(icon),'Choose a Campus icon.')
  const row={event_key:'admin:'+b.requestId,channel,kind:b.kind,title:field(b.title,160,'title'),body:field(b.body,1000,'message'),
    path:localDestination(b.path),icon,device_id:device,audiences,publish_at:dateValue(b.publish_at)||new Date().toISOString()}
  database(await sb.from('campus_notices').upsert(row,{onConflict:'event_key',ignoreDuplicates:true}))
  await dispatchAfterSave()
  return res.status(201).json({ok:true})
},true)
