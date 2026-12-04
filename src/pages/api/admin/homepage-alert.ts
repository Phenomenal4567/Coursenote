import type { NextApiRequest, NextApiResponse } from 'next'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin } from '../../../lib/supabase'
import { logAdminAudit } from '../../../lib/push-notifications'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.headers.origin) {
    try {
      if (new URL(req.headers.origin).host !== req.headers.host) {
        return res.status(403).json({ error: 'Invalid origin' })
      }
    } catch {
      return res.status(403).json({ error: 'Invalid origin' })
    }
  }
  const token = req.cookies.admin_token
  if (!token || !verifyAdminToken(token)) return res.status(401).json({ error: 'Please sign in as an admin.' })
  if (req.method !== 'PUT') {
    res.setHeader('Allow', 'PUT')
    return res.status(405).end()
  }
  const { message, enabled } = req.body ?? {}
  if (typeof enabled !== 'boolean' || typeof message !== 'string' || message.length > 500) {
    return res.status(400).json({ error: 'Enter a message of up to 500 characters and choose whether to show it.' })
  }
  if (enabled && !message.trim()) return res.status(400).json({ error: 'Enter a message before turning the alert on.' })
  try {
    const { data, error } = await supabaseAdmin()
      .from('homepage_alert')
      .update({ message: message.trim(), enabled })
      .eq('id', 1)
      .select('message, enabled')
      .single()
    if (error) throw error
    void logAdminAudit('homepage_alert.update', '1', { enabled })
    return res.json(data)
  } catch {
    return res.status(503).json({ error: 'Could not save the homepage alert. Please try again.' })
  }
}
