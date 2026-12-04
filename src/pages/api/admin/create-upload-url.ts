import type { NextApiRequest, NextApiResponse } from 'next'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin } from '../../../lib/supabase'

function isValidOrigin(req: NextApiRequest): boolean {
  if (!req.headers.origin) return true
  try {
    return new URL(req.headers.origin).host === req.headers.host
  } catch {
    return false
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'POST') return res.status(405).end()
  if (!isValidOrigin(req)) return res.status(403).json({ error: 'Invalid origin' })

  const token = req.cookies?.admin_token
  if (!token || !verifyAdminToken(token)) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const { course_code, filename } = req.body || {}
  if (typeof course_code !== 'string' || !course_code.trim() || typeof filename !== 'string' || !filename.trim()) {
    return res.status(400).json({ error: 'Missing course_code or filename' })
  }
  if (!filename.toLowerCase().endsWith('.pdf')) {
    return res.status(400).json({ error: 'Only PDF files are permitted for course materials.' })
  }

  const safeSlug = course_code
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'course'
  const storageKey = `${Date.now()}-${safeSlug}.pdf`

  const sb = supabaseAdmin()
  const { data, error } = await sb.storage.from('course-pdfs').createSignedUploadUrl(storageKey)

  if (error || !data) {
    return res.status(500).json({ error: 'Failed to create upload URL' })
  }

  return res.status(200).json({
    signedUrl: data.signedUrl,
    token: data.token,
    path: storageKey,
  })
}
