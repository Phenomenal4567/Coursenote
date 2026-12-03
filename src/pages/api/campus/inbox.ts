import { campusRoute, database, expectValue } from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import { pushChannel } from '../../../lib/push-notifications'
import { supabaseAdmin } from '../../../lib/supabase'

export default campusRoute(['GET','POST'],async(req,res)=>{
  const args = {p_device:campusDevice(req,res),p_channel:pushChannel()}
  const sb = supabaseAdmin()
  if(req.method === 'POST') {
    const {id,all} = req.body || {}
    expectValue(all === true || typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id),'Choose a notification.')
    database(await sb.rpc('campus_mark_read',{...args,p_id:all === true ? null : id}))
    return res.json({ok:true})
  }
  const summary = req.query.summary === '1'
  const page = Math.max(0, Math.min(10000,Number.parseInt(String(req.query.page || 0),10) || 0))
  const [count,list] = await Promise.all([
    sb.rpc('campus_inbox',args,{count:'exact',head:true}).eq('is_read',false),
    summary ? Promise.resolve({data:[],error:null}) : sb.rpc('campus_inbox',args).range(page*25,page*25+25),
  ])
  database(count)
  const items = database(list) || []
  return res.json({unread:count.count || 0,items:items.slice(0,25),more:items.length>25})
})
