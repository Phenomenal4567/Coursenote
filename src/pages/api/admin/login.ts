import type { NextApiRequest, NextApiResponse } from 'next'
import { verifyAdminPassword, signAdminToken } from '../../../lib/auth'
import { rateLimit } from '../../../lib/rateLimit'
import { logAdminAudit } from '../../../lib/push-notifications'
import { serialize } from 'cookie'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'POST') return res.status(405).end()

  if (req.headers.origin) {
    try {
      if (new URL(req.headers.origin).host !== req.headers.host) {
        return res.status(403).json({ error: 'Invalid origin' })
      }
    } catch {
      return res.status(403).json({ error: 'Invalid origin' })
    }
  }

  const ip =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    'unknown'
  const { allowed } = rateLimit(`admin-login:${ip}`, 5, 15 * 60 * 1000)
  if (!allowed) {
    void logAdminAudit('auth.login_rate_limited', null, { outcome: 'rate_limited' })
    return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' })
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  if (!password) return res.status(400).json({ error: 'Password required' })

  const valid = await verifyAdminPassword(password)
  if (!valid) {
    void logAdminAudit('auth.login_failed', null, { outcome: 'invalid_credentials' })
    return res.status(401).json({ error: 'Invalid password' })
  }

  const token = signAdminToken('super_admin', 'primary-admin')

  res.setHeader(
    'Set-Cookie',
    serialize('admin_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 2 * 60 * 60, // 2 hours
    })
  )

  void logAdminAudit('auth.login_success', 'primary-admin', { role: 'super_admin' })
  res.status(200).json({ ok: true, role: 'super_admin' })
}
