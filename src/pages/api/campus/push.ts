import { campusRoute, database, expectValue } from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import { pushChannel, pushEndpoint, vapidDetails } from '../../../lib/push-notifications'
import { supabaseAdmin } from '../../../lib/supabase'
import { rateLimit } from '../../../lib/rateLimit'
import { downloadIp } from '../../../lib/download-access'

export default campusRoute(['GET','POST','DELETE'],async(req,res)=>{
  const device = campusDevice(req,res)
  const channel = pushChannel()
  const vapid = vapidDetails()
  const sb = supabaseAdmin()
  if (req.method==='GET') {
    const current = database(await sb.from('campus_push_subscriptions').select('id').eq('device_id',device).eq('channel',channel).maybeSingle())
    return res.json({publicKey:vapid?.publicKey || null,subscribed:Boolean(current)})
  }
  expectValue(rateLimit('push:'+downloadIp(req),60,3600000).allowed,'Please try again later.',429)
  if (req.method==='DELETE') {
    database(await sb.from('campus_push_subscriptions').delete().eq('device_id',device).eq('channel',channel))
    return res.json({ok:true})
  }
  expectValue(vapid,'Push delivery is not configured.',503)
  const sub = req.body || {}
  expectValue(pushEndpoint(sub.endpoint) && typeof sub.keys?.auth==='string' && /^[\w-]{22}$/.test(sub.keys.auth)
    && typeof sub.keys?.p256dh==='string' && /^[\w-]{87}$/.test(sub.keys.p256dh) && Buffer.from(sub.keys.p256dh,'base64url')[0]===4,'Unsupported push subscription.')
  database(await sb.from('campus_push_subscriptions').upsert({
    device_id:device,channel,endpoint:sub.endpoint,keys:{auth:sub.keys.auth,p256dh:sub.keys.p256dh},
  },{onConflict:'device_id,channel'}))
  return res.json({ok:true})
})
