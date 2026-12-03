import {campusRoute,database,expectValue,field,matches,profileFor,settings,audience} from '../../../lib/campus-api'
import {campusDevice} from '../../../lib/campus-session'
import {activeWindow} from '../../../lib/campus-content'
import {verifyAdminToken} from '../../../lib/auth'
import {supabaseAdmin} from '../../../lib/supabase'
export default campusRoute(['GET','POST'],async(req,res)=>{
  const device=campusDevice(req,res),sb=supabaseAdmin(),staff=req.query.admin==='1'
  if(staff) expectValue(verifyAdminToken(req.cookies.admin_token||''),'Admin sign-in required.',401)
  const [config,profile]=await Promise.all([settings(),profileFor(device)])
  const enabled=config.voice && !config.maintenance && activeWindow(config.voice_opens,config.voice_closes)
  const flags={enabled,discussions:enabled&&config.discussions,polls:enabled&&config.polls,posting:enabled&&config.posting,comments:enabled&&config.comments}
  if(req.method==='GET'){
    const page=Math.max(0,parseInt(String(req.query.page))||0)
    let pq=sb.from('campus_posts').select('id,body,status,pinned,closed,created_at,parent_id,audience').order('pinned',{ascending:false}).order('created_at',{ascending:false})
    let polls=sb.from('campus_polls').select('*').order('created_at',{ascending:false})
    if(!staff){
      pq=pq.eq('status','published').containedBy('audience',profile||{})
      polls=polls.eq('archived',false).lte('opens',new Date().toISOString()).containedBy('audience',profile||{})
      if(req.query.parent){
        const parent=database(await sb.from('campus_posts').select('id,audience,status,parent_id').eq('id',req.query.parent).maybeSingle())
        expectValue(parent && !parent.parent_id && parent.status==='published' && matches(parent.audience,profile),'Discussion unavailable.',404)
        pq=pq.eq('parent_id',parent.id)
      }else pq=pq.is('parent_id',null)
    }
    const [posts,ballotsRaw,reports]=await Promise.all([staff||flags.discussions?pq.range(page*30,page*30+29).then(database):[],staff||flags.polls?polls.range(page*30,page*30+29).then(database):[],
      staff?sb.from('campus_reports').select('id,reason,post_id,reviewed').eq('reviewed',false).limit(50).then(database):[]])
    const ballots=ballotsRaw || []
    const ids=ballots.map(b=>b.id)
    const totals=ids.length?database(await sb.rpc('campus_poll_totals',{p_ids:ballots.filter(b=>staff||b.results).map(b=>b.id)})) || []:[]
    const votes=ids.length?database(await sb.from('campus_votes').select('poll_id,choices').eq('device',device).in('poll_id',ids)) || []:[]
    return res.json({flags,posts:posts || [],polls:ballots.map(p=>({...p,choices:votes.find(v=>v.poll_id===p.id)?.choices||[],totals:staff||p.results?p.options.map((_:string,i:number)=>Number(totals.find((t:any)=>t.poll_id===p.id&&t.option_index===i)?.votes||0)):null})),reports:reports || []})
  }
  const {action,id}=req.body
  if(staff){
    if(action==='poll'){
      const options=req.body.options
      expectValue(Array.isArray(options)&&options.length>=2&&options.length<=10,'Enter 2 to 10 choices.')
      const clean=options.map(o=>field(o,120,'option'));expectValue(new Set(clean).size===clean.length,'Use distinct choices.')
      database(await sb.from('campus_polls').insert({question:field(req.body.question,240,'question'),options:clean,multiple:req.body.multiple===true,results:req.body.results===true,audience:audience(req.body.audience),opens:req.body.opens||new Date().toISOString(),closes:req.body.closes||null}))
    }else if(action==='closePoll'||action==='archivePoll'){
      database(await sb.from('campus_polls').update(action==='closePoll'?{closed:true}:{archived:true}).eq('id',id))
    }else if(action==='review'){
      database(await sb.from('campus_reports').update({reviewed:true}).eq('id',id))
    }else{
      const post=database(await sb.from('campus_posts').select('id,device').eq('id',id).maybeSingle());expectValue(post,'Post unavailable.',404)
      if(action==='restrict') database(await sb.from('campus_blocks').upsert({device:post.device}))
      else if(action==='delete') database(await sb.from('campus_posts').delete().eq('id',id))
      else {
        const changes:Record<string,object>={approve:{status:'published'},reject:{status:'rejected'},hide:{status:'hidden'},archive:{status:'archived'},pin:{pinned:true},unpin:{pinned:false},close:{closed:true},reopen:{closed:false}}
        expectValue(Object.hasOwn(changes,action),'Unknown moderation action.');database(await sb.from('campus_posts').update(changes[action]).eq('id',id))
      }
    }
    database(await sb.from('campus_audit').insert({entity:'student_voice',operation:action,record_id:id||null}))
  }else{
    expectValue(flags.enabled,'Student Voice is closed.',403)
    expectValue(!database(await sb.from('campus_blocks').select('device').eq('device',device).maybeSingle()),'Posting restricted.',403)
    expectValue(database(await sb.rpc('campus_allow',{p_device:device,p_action:'voice',p_limit:config.hourly_limit})),'Hourly participation limit reached.',429)
    if(action==='vote'){
      expectValue(flags.polls,'Polls are closed.',403)
      const r=await sb.rpc('campus_vote',{p_device:device,p_poll:id,p_choices:req.body.choices})
      expectValue(!r.error,'Vote unavailable. Refresh to check the poll and your vote.',409)
    }else{
      expectValue(flags.discussions,'Discussions are closed.',403)
      let target=profile?.university_id?{university_id:profile.university_id}:{university_id:'lasustech'}
      if(id){
        const parent=database(await sb.from('campus_posts').select('*').eq('id',id).maybeSingle())
        expectValue(parent && matches(parent.audience,profile||{university_id:'lasustech'}) && parent.status==='published','Post unavailable.',404)
        if(action==='report'){
          database(await sb.from('campus_reports').upsert({device,post_id:id,reason:field(req.body.reason,500,'reason')},{onConflict:'device,post_id',ignoreDuplicates:true}))
          return res.json({ok:true})
        }
        expectValue(flags.comments && !parent.parent_id && !parent.closed,'Replies are closed.',403);target=parent.audience
      }else expectValue(flags.posting && profile,'Complete academic setup to post in an open discussion.',403)
      expectValue(action==='post','Unknown action.')
      const body=field(req.body.body,1800,'message')
      expectValue(!/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?234|0)[\s()-]*[789](?:[\s()-]*\d){9}\b/i.test(body),'Remove personal contact information.')
      database(await sb.from('campus_posts').insert({device,audience:target,parent_id:id||null,body,status:config.moderate?'pending':'published'}))
    }
  }
  res.json({ok:true})
})
