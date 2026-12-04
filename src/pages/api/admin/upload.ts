import type { NextApiRequest, NextApiResponse } from 'next'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin } from '../../../lib/supabase'
import { logAdminAudit } from '../../../lib/push-notifications'
import formidable, { Fields, Files } from 'formidable'
import { readFile, unlink } from 'fs/promises'

export const config = {
  api: {
    bodyParser: false,
  },
}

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

  const form = formidable({ maxFileSize: 50 * 1024 * 1024, maxFiles: 1 })

  let fields: Fields
  let files: Files
  try {
    ;[fields, files] = await form.parse(req)
  } catch {
    return res.status(400).json({ error: 'Failed to parse upload' })
  }

  const fieldsRecord = fields as Record<string, unknown>
  const get = (fieldName: string): string => {
    const value = fieldsRecord[fieldName]
    return Array.isArray(value) ? String(value[0] ?? '').trim() : String(value ?? '').trim()
  }

  const title = get('title').slice(0, 200)
  const course_code = get('course_code').slice(0, 40)
  const level = get('level')
  const semester = get('semester')
  const description = get('description').slice(0, 2000) || null
  const editingId = get('editingId') || null

  if (!title || !course_code || !level || !semester) {
    return res.status(400).json({ error: 'Missing required fields' })
  }

  const sb = supabaseAdmin()
  const uploadedFile = (files as Record<string, any>).file
  const file = Array.isArray(uploadedFile) ? uploadedFile[0] : uploadedFile

  let file_path: string | null = null
  let file_size = 0
  let file_size_label = ''

  if (file?.filepath) {
    try {
      const fileBuffer = await readFile(file.filepath)
      if (fileBuffer.length < 5 || fileBuffer.subarray(0, 5).toString() !== '%PDF-') {
        return res.status(415).json({ error: 'Only valid PDF documents are accepted.' })
      }
      const safeSlug = course_code.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'course'
      const storageKey = `${Date.now()}-${safeSlug}.pdf`

      const { error: storageErr } = await sb.storage
        .from('course-pdfs')
        .upload(storageKey, fileBuffer, { contentType: 'application/pdf', upsert: false })

      if (storageErr) {
        return res.status(500).json({ error: 'Storage upload failed' })
      }

      file_path = storageKey
      file_size = fileBuffer.length
      const mb = file_size / (1024 * 1024)
      file_size_label = mb >= 1 ? `${mb.toFixed(1)} MB` : `${(file_size / 1024).toFixed(0)} KB`
    } finally {
      await unlink(file.filepath).catch(() => {})
    }
  }

  if (editingId) {
    const updateData: Record<string, unknown> = { title, course_code, level, semester, description }
    if (file_path) {
      updateData.file_path = file_path
      updateData.file_size = file_size
      updateData.file_size_label = file_size_label
    }
    const { error } = await sb.from('courses').update(updateData).eq('id', editingId)
    if (error) return res.status(500).json({ error: 'Failed to update course' })
    void logAdminAudit('courses.upload_update', editingId, { course_code })
    return res.status(200).json({ ok: true })
  }

  if (!file_path) {
    return res.status(400).json({ error: 'PDF file required for new course' })
  }

  const { error } = await sb.from('courses').insert({
    title,
    course_code,
    level,
    semester,
    description,
    file_path,
    file_size,
    file_size_label,
  })
  if (error) return res.status(500).json({ error: 'Failed to save course' })
  void logAdminAudit('courses.upload_create', course_code)
  return res.status(201).json({ ok: true })
}
