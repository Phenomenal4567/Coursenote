import type { NextApiRequest, NextApiResponse } from 'next'
import { serialize } from 'cookie'
import { getAdminSession } from '../../../lib/auth'
import { logAdminAudit } from '../../../lib/push-notifications'

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).end()

  const session = getAdminSession(req.cookies.admin_token || '')
  if (session) {
    void logAdminAudit('auth.logout', session.actor, { role: session.role })
  }

  res.setHeader(
    'Set-Cookie',
    serialize('admin_token', '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    })
  )
  res.status(200).json({ ok: true })
}
