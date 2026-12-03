import {campusRoute,database,expectValue,field} from '../../../lib/campus-api'
import {campusDevice} from '../../../lib/campus-session'
import {requestCategories,requestStates} from '../../../lib/campus-content'
import {verifyAdminToken} from '../../../lib/auth'
import {supabaseAdmin} from '../../../lib/supabase'
import {notifyDevice} from '../../../lib/push-notifications'

export default campusRoute(['GET','POST'],async(req,res)=>{
  const device=campusDevice(req,res),sb=supabaseAdmin(),staff=req.query.admin==='1'
  if(staff) expectValue(verifyAdminToken(req.cookies.admin_token||''),'Admin sign-in required.',401)
  const base=()=>{const q=sb.from('campus_requests').select('id,reference,subject,category,status,updated_at');return staff?q:q.eq('device',device).neq('status','archived')}
  const id=req.method==='GET'?req.query.id:req.body.id
  if(req.method==='GET'){
    if(typeof id==='string'){
      const thread=database(await base().eq('id',id).maybeSingle()); expectValue(thread,'Request unavailable.',404)
      const messages=database(await sb.from('campus_messages').select('id,staff,body,created_at,campus_attachments(id,name)').eq('request_id',id).order('created_at').limit(500))
      return res.json({thread,messages})
    }
    let q=base()
    if(typeof req.query.status==='string' && req.query.status) q=q.eq('status',req.query.status)
    if(typeof req.query.q==='string' && req.query.q) q=q.ilike('subject','%'+req.query.q.slice(0,100)+'%')
    const page=Math.max(0,parseInt(String(req.query.page))||0)
    return res.json({items:database(await q.order('updated_at',{ascending:false}).range(page*30,page*30+29))})
  }
  if(!staff) expectValue(database(await sb.rpc('campus_allow',{p_device:device,p_action:'help',p_limit:20})),'Hourly request limit reached.',429)
  const {action,category,subject,body,status}=req.body
  if(action==='create' && !staff){
    expectValue(requestCategories.includes(category),'Choose a category.')
    const id=database(await sb.rpc('campus_request_open',{p_device:device,p_category:category,p_subject:field(subject,180,'subject'),p_body:field(body,4000,'message')}))
    return res.status(201).json({id})
  }
  const thread=database(await base().eq('id',id).maybeSingle()); expectValue(thread,'Request unavailable.',404)
  if(action==='update' && staff){
    expectValue(requestStates.includes(status) && requestCategories.includes(category),'Invalid request details.')
    database(await sb.from('campus_requests').update({status,category,updated_at:new Date().toISOString()}).eq('id',id))
  } else {
    expectValue(action==='reply' && !['archived','closed'].includes(thread.status),'Conversation closed.',409)
    const mid=database(await sb.rpc('campus_reply',{p_device:device,p_staff:staff,p_request:id,p_body:field(body,4000,'message')}))
    if(staff){
      const owner=database(await sb.from('campus_requests').select('device').eq('id',id).single())
      if(owner) await notifyDevice(owner.device,'Reply to request #'+thread.reference,'Open Help & Requests to read the private reply.','/help?id='+id,'help:'+mid)
    }
    return res.json({id,messageId:mid})
  }
  res.json({ok:true})
})
