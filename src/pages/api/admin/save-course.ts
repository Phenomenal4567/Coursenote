import type { NextApiRequest, NextApiResponse } from 'next'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin } from '../../../lib/supabase'
import { normalizeAudienceGroups } from '../../../lib/targeting'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end()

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
  } = req.body

  if (!title || !course_code || !level || !semester) {
    return res.status(400).json({ error: 'Missing required fields' })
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
    title: String(title).trim(),
    course_code: String(course_code).trim(),
    level,
    semester,
    description: description ? String(description).trim() : null,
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
    // Pre-migration fallback if `audience` / `audiences` / `protected` columns are not yet applied in Supabase
    if (error && (error.code === 'PGRST204' || /audience|protected/i.test(error.message || ''))) {
      const retry = await sb.from('courses').update(baseFields).eq('id', editingId)
      error = retry.error
    }
    if (error) return res.status(500).json({ error: error.message })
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

  if (error) return res.status(500).json({ error: error.message })
  return res.status(201).json({ ok: true })
}
