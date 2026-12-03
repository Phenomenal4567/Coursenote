import {campusRoute,database,expectValue,profileFor} from '../../../lib/campus-api'
import {campusDevice} from '../../../lib/campus-session'
import {campaignAccess} from '../../../lib/campus-materials'
import {supabaseAdmin} from '../../../lib/supabase'
export default campusRoute(['GET','POST'],async(req,res)=>{
  const device=campusDevice(req,res),profile=await profileFor(device),access=await campaignAccess(device,profile)
  if(req.method==='GET') return res.json(access)
  expectValue(access.mode==='campaign' && access.campaign.id===req.body.id && access.campaign.revision===req.body.revision,'Campaign changed. Reopen this material.',409)
  const sb=supabaseAdmin(),action=req.body.action
  expectValue(database(await sb.rpc('campus_allow',{p_device:device,p_action:'campaign',p_limit:150})),'Please try again later.',429)
  if(action==='impression' || action==='click'){
    database(await sb.from('campus_ad_events').insert({campaign_id:access.campaign.id,kind:action}))
    return res.json({ok:true})
  }
  expectValue(action==='complete' && Number.isInteger(req.body.step),'Invalid task.')
  const result=await sb.rpc('campus_ad_step',{p_device:device,p_campaign:access.campaign.id,p_revision:access.campaign.revision,p_step:req.body.step})
  expectValue(!result.error,'Refresh this campaign before continuing.',409)
  res.json({step:result.data.step,expiresAt:result.data.expires_at})
})
