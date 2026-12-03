import type { NextApiRequest, NextApiResponse } from 'next'
import type { GetServerSideProps } from 'next'
import { verifyAdminToken } from './auth'
import { supabaseAdmin } from './supabase'

export class RequestError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export function expectValue(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new RequestError(status, message)
}
export function field(value: unknown, max: number, label: string) {
  expectValue(typeof value === 'string' && value.trim() && value.trim().length <= max, 'Enter a valid ' + label)
  return value.trim()
}
export function database<T>(result: { data: T; error: unknown }) {
  if (result.error) throw new RequestError(503, 'Campus data is temporarily unavailable.')
  return result.data
}
export const adminPage: GetServerSideProps = async ({req,res}) => {
  res.setHeader('Cache-Control','private, no-store')
  return verifyAdminToken(req.cookies.admin_token || '') ? { props: {} } : { redirect: { destination:'/admin', permanent:false } }
}
export function campusRoute(methods: string[], handler: (req: NextApiRequest, res: NextApiResponse) => Promise<unknown>, admin = false) {
  return async (req: NextApiRequest, res: NextApiResponse) => {
    res.setHeader('Cache-Control','private, no-store')
    if (!methods.includes(req.method || '')) { res.setHeader('Allow',methods); return res.status(405).end() }
    try {
      if (admin) expectValue(verifyAdminToken(req.cookies.admin_token || ''), 'Admin sign-in required.', 401)
      if (req.method !== 'GET') {
        expectValue(req.headers['content-type']?.startsWith('application/json'), 'Send JSON.', 415)
        if (req.headers.origin) expectValue(new URL(req.headers.origin).host === req.headers.host, 'Invalid origin.', 403)
      }
      return await handler(req,res)
    } catch (error) {
      return res.status(error instanceof RequestError ? error.status : 503).json({error:error instanceof RequestError ? error.message : 'Unable to complete this request. Please try again.'})
    }
  }
}
export const audienceFields = ['university_id','college_id','department_id','programme_id','level'] as const
export type Audience = Partial<Record<typeof audienceFields[number],string>>
export function audience(value: unknown): Audience {
  if (!value || typeof value !== 'object') return {}
  const entries = Object.entries(value).filter(([,v]) => v !== '')
  expectValue(entries.every(([k,v]) => audienceFields.some(key => key === k) && typeof v === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(v)), 'Invalid audience.')
  return Object.fromEntries(entries)
}
export function matches(target: Audience, profile: Audience | null) {
  return Object.entries(target || {}).every(([key,val]) => profile?.[key as keyof Audience] === val)
}
export async function profileFor(device: string): Promise<Audience | null> {
  const res = await supabaseAdmin().from('campus_profiles').select('university_id,college_id,department_id,programme_id,level').eq('id',device).maybeSingle()
  if (res.error && ['PGRST205','42P01'].includes((res.error as {code?:string}).code || '')) return null
  return database(res)
}
export async function settings() {
  return database(await supabaseAdmin().from('campus_settings').select('*').eq('id',1).single())
}
