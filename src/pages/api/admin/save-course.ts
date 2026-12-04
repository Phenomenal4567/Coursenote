import type { NextApiRequest, NextApiResponse } from 'next'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin } from '../../../lib/supabase'
import { normalizeAudienceGroups } from '../../../lib/targeting'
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
  if (req.method !== 'POST') return res.status(405).end()
  if (!isValidOrigin(req)) return res.status(403).json({ error: 'Invalid origin' })

  const token = req.cookies?.admin_token
  if (!token || !verifyAdminToken(token)) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const {
    title,
    course_code,
    level,
    semester,
    description,
    file_path,
    file_size,
    editingId,
    audiences: rawAudiences,
    protected: isProtected,
  } = req.body || {}

  if (!title || !course_code || !level || !semester) {
    return res.status(400).json({ error: 'Missing required fields' })
  }
  if (file_path && (typeof file_path !== 'string' || file_path.includes('..') || !/^[a-zA-Z0-9._-]+\.pdf$/i.test(file_path))) {
    return res.status(400).json({ error: 'Invalid PDF file path' })
  }

  let audiences
  try {
    audiences =
      rawAudiences === undefined
        ? [{ university_id: 'lasustech' }]
        : normalizeAudienceGroups(rawAudiences)
  } catch (e) {
    return res.status(400).json({ error: e instanceof Error ? e.message : 'Invalid audience targeting.' })
  }

  const primaryAudience = audiences[0] || {}
  const sb = supabaseAdmin()

  let file_size_label = ''
  if (file_size) {
    const mb = Number(file_size) / (1024 * 1024)
    file_size_label = mb >= 1 ? `${mb.toFixed(1)} MB` : `${(Number(file_size) / 1024).toFixed(0)} KB`
  }

  const baseFields: Record<string, unknown> = {
    title: String(title).trim().slice(0, 200),
    course_code: String(course_code).trim().slice(0, 40),
    level: String(level).trim(),
    semester: String(semester).trim(),
    description: description ? String(description).trim().slice(0, 2000) : null,
  }

  if (file_path) {
    baseFields.file_path = file_path
    baseFields.file_size = Number(file_size)
    baseFields.file_size_label = file_size_label
  }

  const protectedFlag = isProtected !== false

  if (editingId) {
    const withTargeting = { ...baseFields, audience: primaryAudience, audiences, protected: protectedFlag }
    let { error } = await sb.from('courses').update(withTargeting).eq('id', editingId)
    if (error && (error.code === 'PGRST204' || /audience|protected/i.test(error.message || ''))) {
      const retry = await sb.from('courses').update(baseFields).eq('id', editingId)
      error = retry.error
    }
    if (error) return res.status(500).json({ error: 'Failed to update course' })
    void logAdminAudit('courses.update', String(editingId), { course_code: baseFields.course_code, protected: protectedFlag })
    return res.status(200).json({ ok: true })
  }

  if (!file_path) {
    return res.status(400).json({ error: 'PDF file required for new course' })
  }

  const insertWithTargeting = { ...baseFields, audience: primaryAudience, audiences, protected: protectedFlag }
  let { error } = await sb.from('courses').insert(insertWithTargeting)
  if (error && (error.code === 'PGRST204' || /audience|protected/i.test(error.message || ''))) {
    const retry = await sb.from('courses').insert(baseFields)
    error = retry.error
  }

  if (error) return res.status(500).json({ error: 'Failed to save course' })
  void logAdminAudit('courses.create', String(baseFields.course_code), { protected: protectedFlag })
  return res.status(201).json({ ok: true })
}
