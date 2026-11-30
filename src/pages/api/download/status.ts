import type { NextApiRequest, NextApiResponse } from 'next'
import { getDownloadAccess } from '../../../lib/download-access'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()
  try {
    const result = await getDownloadAccess(req)
    return res.json(result.access)
  } catch {
    return res.status(503).json({ error: 'Could not check download access. Try again.' })
  }
}
