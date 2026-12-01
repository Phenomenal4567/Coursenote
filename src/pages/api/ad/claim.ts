import type { NextApiRequest, NextApiResponse } from 'next'
import { downloadIp, getDownloadAccess } from '../../../lib/download-access'
import { rateLimit } from '../../../lib/rateLimit'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()
  if (!req.headers['content-type']?.startsWith('application/json') || req.body?.posted !== true) {
    return res.status(400).json({ error: 'Confirm you have posted the flyer and write-up to your Status.' })
  }
  if (!rateLimit(`ad-claim:${downloadIp(req)}`, 20, 60 * 60 * 1000).allowed) {
    return res.status(429).json({ error: 'Too many claim attempts. Please try again later.' })
  }
  try {
    const result = await getDownloadAccess(req, 'claim')
    if (!result) return res.status(400).json({ error: 'Allow cookies and reload CourseNotes to claim your reward.' })
    if (!result.access.expiresAt) {
      return res.status(409).json({ error: 'Copy the write-up, switch to WhatsApp and return before claiming.', step: result.access.step })
    }
    return res.json(result.access)
  } catch {
    return res.status(503).json({ error: 'Could not save your reward. Please try again.' })
  }
}
