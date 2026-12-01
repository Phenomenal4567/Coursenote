import type { NextApiRequest, NextApiResponse } from 'next'
import { getDownloadAccess, downloadIp } from '../../../lib/download-access'
import { rateLimit } from '../../../lib/rateLimit'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()
  const action = req.body?.action
  if (!req.headers['content-type']?.startsWith('application/json') || (action !== 'copied' && action !== 'returned')) {
    return res.status(400).json({ error: 'Unknown sharing step.' })
  }
  if (!rateLimit(`share-progress:${downloadIp(req)}`, 120, 60 * 60 * 1000).allowed) {
    return res.status(429).json({ error: 'Too many attempts. Please try again later.' })
  }
  try {
    const result = await getDownloadAccess(req, action)
    if (!result) return res.status(400).json({ error: 'Allow cookies and reload CourseNotes to continue.' })
    return res.json(result.access)
  } catch {
    return res.status(503).json({ error: 'Could not save your sharing progress. Please try again.' })
  }
}
