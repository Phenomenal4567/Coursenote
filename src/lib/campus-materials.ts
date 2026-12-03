import {supabaseAdmin} from './supabase'
import {database,expectValue,matches,profileFor,settings,type Audience} from './campus-api'
import {activeWindow} from './campus-content'

export const courseColumns='id,title,course_code,level,semester,description,file_size,file_size_label,download_count,created_at,category,featured,protected,audience,audiences'
export function publishedCourses(profile:Audience|null) {
  const university=profile?.university_id || 'lasustech'
  expectValue(/^[a-zA-Z0-9_-]+$/.test(university),'Invalid university.')
  return supabaseAdmin().from('courses').select(courseColumns).eq('visible',true).eq('archived',false)
    .lte('publish_at',new Date().toISOString()).or('audience->>university_id.is.null,audience->>university_id.eq.'+university)
}
export async function material(device:string,id:string) {
  const profile=await profileFor(device)
  const course=database(await publishedCourses(profile).eq('id',id).maybeSingle())
  expectValue(course,'Material unavailable.',404)
  return {profile,course}
}
export async function campaignAccess(device:string,profile:Audience|null) {
  const sb=supabaseAdmin()
  const config=await settings()
  if(!config.ads) return {mode:'open' as const}
  const campaigns=database(await sb.from('campus_campaigns').select('*').eq('enabled',true).eq('archived',false).order('created_at',{ascending:false}).order('id')) || []
  const campaign=campaigns.find(c=>activeWindow(c.starts_at,c.ends_at) && matches(c.audience,profile))
  if(!campaign) return {mode:config.legacy_ad?'legacy' as const:'open' as const,cutoff:config.grant_cutoff as string}
  const progress=database(await sb.from('campus_ad_progress').select('revision,step,expires_at,granted_at').eq('device',device).eq('campaign_id',campaign.id).maybeSingle())
  const current=progress?.revision===campaign.revision
  const grant=current && progress?.expires_at && Date.parse(progress.expires_at)>Date.now() && (config.grant_cutoff==='-infinity' || Date.parse(progress.granted_at)>=Date.parse(config.grant_cutoff))
  return {mode:'campaign' as const,campaign,step:current&&!progress?.expires_at?progress?.step||0:0,expiresAt:grant?progress.expires_at:null}
}
