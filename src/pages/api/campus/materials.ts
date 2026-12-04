import {campusRoute,database,expectValue,profileFor} from '../../../lib/campus-api'
import {campusDevice} from '../../../lib/campus-session'
import {material,publishedCourses} from '../../../lib/campus-materials'
import {enforceStudentFeature} from '../../../lib/platform-settings'
import {supabaseAdmin} from '../../../lib/supabase'
export default campusRoute(['GET','POST'],async(req,res)=>{
  if (!(await enforceStudentFeature(res, req.method === 'POST' ? 'bookmarks' : 'materials'))) return
  const device=campusDevice(req,res), sb=supabaseAdmin()
  if(req.method==='POST'){
    const {id,saved}=req.body
    expectValue(typeof id==='string' && typeof saved==='boolean','Invalid bookmark.')
    await material(device,id)
    database(saved?await sb.from('campus_bookmarks').upsert({device,course_id:id}):await sb.from('campus_bookmarks').delete().eq('device',device).eq('course_id',id))
    return res.json({ok:true})
  }
  const profile=await profileFor(device)
  const page=Math.max(0,Number.parseInt(String(req.query.page),10)||0)
  let query=publishedCourses(profile)
  if(req.query.group!=='browse' && profile) {
    for(const key of ['college_id','department_id','programme_id'] as const){
      const value=profile[key]
      if(value && /^[a-zA-Z0-9_-]+$/.test(value)) query=query.or('audience->>'+key+'.is.null,audience->>'+key+'.eq.'+value)
      else query=query.is('audience->>'+key,null)
    }
    if(profile.level && !req.query.level) query=query.eq('level',profile.level)
  }
  for(const key of ['level','semester','category','course_code'] as const) if(typeof req.query[key]==='string' && req.query[key]) query=query.eq(key,req.query[key])
  if(typeof req.query.q==='string' && req.query.q.trim()){
    const q=req.query.q.replace(/[^\p{L}\p{N} -]/gu,'').slice(0,100)
    if(q) query=query.or('title.ilike.%'+q+'%,course_code.ilike.%'+q+'%')
  }
  const saved=(database(await sb.from('campus_bookmarks').select('course_id').eq('device',device).limit(1000)) || []).map(r=>r.course_id)
  if(req.query.saved==='1') query=query.in('id',saved)
  if(req.query.history==='1'){
    const history=database(await sb.from('verified_downloads').select('file_id').eq('device',device).order('downloaded_at',{ascending:false}).limit(500)) || []
    query=query.in('id',history.map(h=>h.file_id))
  }
  const items=database(await query.order('featured',{ascending:false}).order(req.query.sort==='downloads'?'download_count':req.query.sort==='level'?'level':'created_at',{ascending:req.query.sort==='level'}).order('id').range(page*24,page*24+24)) || []
  res.json({items:items.slice(0,24),more:items.length>24,saved})
})
