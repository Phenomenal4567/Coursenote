import type { NextApiRequest, NextApiResponse } from 'next'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin } from '../../../lib/supabase'
import { logAdminAudit } from '../../../lib/push-notifications'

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
  if (req.method !== 'DELETE') return res.status(405).end()
  if (!isValidOrigin(req)) return res.status(403).json({ error: 'Invalid origin' })

  const token = req.cookies?.admin_token
  if (!token || !verifyAdminToken(token)) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const { id } = req.query
  if (!id || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) {
    return res.status(400).json({ error: 'Invalid course id' })
  }

  const sb = supabaseAdmin()
  const { data: course } = await sb.from('courses').select('file_path, title').eq('id', id).maybeSingle()

  if (course?.file_path) {
    await sb.storage.from('course-pdfs').remove([course.file_path])
  }

  const { error } = await sb.from('courses').delete().eq('id', id)
  if (error) return res.status(500).json({ error: 'Failed to delete course' })

  void logAdminAudit('courses.delete', id, { title: course?.title || null })
  res.status(200).json({ ok: true })
}
