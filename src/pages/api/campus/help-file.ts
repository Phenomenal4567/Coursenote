import type {NextApiRequest,NextApiResponse} from 'next'
import formidable from 'formidable'
import {readFile,unlink} from 'fs/promises'
import {randomUUID} from 'crypto'
import {supabaseAdmin} from '../../../lib/supabase'
import {campusDevice} from '../../../lib/campus-session'
import {verifyAdminToken} from '../../../lib/auth'
import {database,settings} from '../../../lib/campus-api'

export const config={api:{bodyParser:false}}
export default async function handler(req:NextApiRequest,res:NextApiResponse){
  const device=campusDevice(req,res),sb=supabaseAdmin(),staff=req.query.admin==='1'&&verifyAdminToken(req.cookies.admin_token||'')
  const id=req.query.id
  if(typeof id!=='string') return res.status(400).end()
  try{
    let msgId=id
    let attachment
    if(req.method==='GET'){
      attachment=database(await sb.from('campus_attachments').select('message_id,path,name,mime').eq('id',id).maybeSingle())
      if(!attachment) return res.status(404).end()
      msgId=attachment.message_id
    }else if(req.method!=='POST'){res.setHeader('Allow','POST, GET');return res.status(405).end()}
    const message=database(await sb.from('campus_messages').select('request_id,staff').eq('id',msgId).maybeSingle())
    const thread=message && database(await sb.from('campus_requests').select('device,status').eq('id',message.request_id).maybeSingle())
    if(!thread || (!staff && (thread.device!==device||thread.status==='archived')))return res.status(404).end()
    if(attachment){
      const blob=database(await sb.storage.from('course-pdfs').download(attachment.path))
      if(!blob)return res.status(404).end()
      res.setHeader('Content-Type',attachment.mime);res.setHeader('X-Content-Type-Options','nosniff')
      res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(attachment.name))
      return res.send(Buffer.from(await blob.arrayBuffer()))
    }
    if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host)return res.status(403).end()
    if(!message||Boolean(staff)!==message.staff||['archived','closed'].includes(thread.status)) return res.status(403).end()
    if(!database(await sb.rpc('campus_allow',{p_device:device,p_action:'attachment',p_limit:12})))return res.status(429).end()
    const {upload_mb}=await settings()
    const form=formidable({maxFileSize:upload_mb*1024*1024,maxFiles:1,maxFields:1,maxFieldsSize:1024})
    const [,files]=await form.parse(req)
    const file=files.file?.[0]
    if(!file)return res.status(400).json({error:'Select an image or PDF.'})
    try{
      const bytes=await readFile(file.filepath)
      const mime=bytes.subarray(0,5).toString()==='%PDF-'?'application/pdf':bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'image/png':bytes.subarray(0,3).toString('hex')==='ffd8ff'?'image/jpeg':null
      if(!mime) return res.status(415).json({error:'Choose a PDF, PNG or JPEG.'})
      const path='help/'+thread.device+'/'+randomUUID()
      database(await sb.storage.from('course-pdfs').upload(path,bytes,{contentType:mime}))
      const r=await sb.from('campus_attachments').insert({message_id:msgId,path,name:(file.originalFilename||'attachment').slice(0,160),mime})
      if(r.error){await sb.storage.from('course-pdfs').remove([path]);throw new Error()}
      return res.json({ok:true})
    }finally{await unlink(file.filepath).catch(()=>{})}
  }catch{return res.status(400).json({error:'File unavailable or exceeds the configured upload limit.'})}
}
