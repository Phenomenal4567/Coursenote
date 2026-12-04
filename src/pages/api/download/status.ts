import type { NextApiRequest, NextApiResponse } from 'next'
import { resolveDownloadAccess } from '../../../lib/campaigns-server'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).end()
  try {
    const fileId = typeof req.query.fileId === 'string' ? req.query.fileId : undefined
    const { access } = await resolveDownloadAccess(req, res, fileId)
    return res.json(access)
  } catch {
    return res.status(503).json({ error: 'Could not check download access. Try again.' })
  }
}
