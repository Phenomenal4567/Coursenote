import type { NextApiRequest, NextApiResponse } from 'next'
import { supabaseAdmin } from '../../../lib/supabase'
import { signDownloadToken, hashToken } from '../../../lib/auth'
import { downloadIp } from '../../../lib/download-access'
import { resolveDownloadAccess } from '../../../lib/campaigns-server'
import { enforceStudentFeature } from '../../../lib/platform-settings'
import { rateLimit } from '../../../lib/rateLimit'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'POST') return res.status(405).end()
  if (!(await enforceStudentFeature(res, 'materials'))) return

  const { fileId, preview } = req.query
  const isPreview = preview === '1'
  if (!fileId || typeof fileId !== 'string') return res.status(400).json({ error: 'Missing fileId' })
  if (!rateLimit(`dl-request:${downloadIp(req)}`, isPreview ? 25 : 15, 60 * 60 * 1000).allowed) {
    return res.status(429).json({ error: 'Rate limit exceeded. Try again later.' })
  }

  try {
    const { access, sessionId } = await resolveDownloadAccess(req, res, fileId)
    if (!access.unlocked) {
      return res.status(403).json({
        error: 'Complete the required advertisement steps to unlock downloads.',
        mode: access.mode,
      })
    }

    const sb = supabaseAdmin()
    const { data: course } = await sb.from('courses').select('id,title').eq('id', fileId).single()
    if (!course) return res.status(404).json({ error: 'Course not found' })

    const token = signDownloadToken(fileId, sessionId)
    const { error } = await sb.from('download_tokens').insert({
      token_hash: hashToken(token),
      file_id: fileId,
      session_id: sessionId,
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      redeemed: false,
    })
    if (error) throw new Error('Could not store download token')
    const url = `/api/download/serve?token=${encodeURIComponent(token)}${isPreview ? '&preview=1' : ''}`
    return res.json({ url, filename: `${course.title}.pdf` })
  } catch {
    return res.status(503).json({ error: 'Downloads are temporarily unavailable. Please try again.' })
  }
}
