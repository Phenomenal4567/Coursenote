import type { NextApiRequest } from 'next'
import type { IncomingMessage, ServerResponse } from 'http'
import { randomUUID } from 'crypto'
import { serialize } from 'cookie'
import { generateSessionId, hashToken } from './auth'
import { supabaseAdmin } from './supabase'

export interface DownloadAccess {
  step: 'copy' | 'leave' | 'confirm'
  expiresAt: string | null
  checkedAt: string
}

const COOKIE = 'cn_share_browser'

function browserId(cookies: Partial<Record<string, string>>) {
  const id = cookies[COOKIE]
  return id && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ? id : null
}

export function prepareRewardBrowser(cookies: NextApiRequest['cookies'], res: ServerResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (!browserId(cookies)) {
    res.setHeader('Set-Cookie', serialize(COOKIE, randomUUID(), {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
      path: '/', maxAge: 365 * 24 * 60 * 60,
    }))
  }
}

export function downloadIp(req: IncomingMessage) {
  const forwarded = req.headers['x-forwarded-for']
  return (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0] || req.socket.remoteAddress || 'unknown'
}

type AccessResult = { access: DownloadAccess; sessionId: string }

type ShareAction = 'copied' | 'returned' | 'claim'
export function getDownloadAccess(req: NextApiRequest): Promise<AccessResult>
export function getDownloadAccess(req: NextApiRequest, action: ShareAction): Promise<AccessResult | null>
export async function getDownloadAccess(req: NextApiRequest, action: ShareAction | 'status' = 'status') {
  const sessionId = generateSessionId(downloadIp(req))
  const id = browserId(req.cookies)
  if (action !== 'status' && !id) return null

  const { data, error } = await supabaseAdmin().rpc('status_share_access', {
    p_browser_key: id ? hashToken(id) : null, p_action: action,
  })
  if (error || !data) throw new Error('Could not read download access')
  return { access: data as DownloadAccess, sessionId }
}
