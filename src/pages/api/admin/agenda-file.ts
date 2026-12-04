import type { NextApiRequest, NextApiResponse } from 'next'
import { randomUUID } from 'crypto'
import { verifyAdminToken } from '../../../lib/auth'
import { fileMimes } from '../../../lib/agenda-publication'
import { supabaseAdmin } from '../../../lib/supabase'
import { settings } from '../../../lib/campus-api'

export const config = { api: { bodyParser: false } }

function fits(data: Buffer, ext: string): boolean {
  if (ext === 'pdf') return data.subarray(0, 5).toString() === '%PDF-'
  if (ext === 'png') return data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
  if (ext === 'jpg' || ext === 'jpeg') return data.subarray(0, 3).toString('hex') === 'ffd8ff'
  if (ext === 'webp') {
    return data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP'
  }
  if (ext === 'doc' || ext === 'xls') return data.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1'
  return (
    (ext === 'docx' || ext === 'xlsx') &&
    data.readUInt32LE(0) === 0x04034b50 &&
    data.includes(Buffer.from('[Content_Types].xml')) &&
    data.includes(Buffer.from(ext === 'docx' ? 'word/document.xml' : 'xl/workbook.xml'))
  )
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store')
  if (!verifyAdminToken(req.cookies.admin_token || '')) return res.status(401).end()
  if (req.method !== 'POST') return res.status(405).end()
  if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return res.status(403).end()

  const name = typeof req.query.name === 'string' ? req.query.name.trim() : ''
  const ext = name.split('.').pop()?.toLowerCase() || ''
  if (!name || name.length > 160 || !(ext in fileMimes)) {
    return res.status(400).json({ error: 'Choose a PDF, Word, Excel, JPEG, PNG, or WebP file.' })
  }

  try {
    let configuredMb = 4
    try {
      const s = await settings()
      if (s?.upload_mb) configuredMb = Math.min(4, Math.max(1, Number(s.upload_mb)))
    } catch {
      /* Pre-migration fallback: default 4 MB within Vercel serverless limit */
    }
    const limit = configuredMb * 1024 * 1024
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      const bytes = Buffer.from(chunk)
      size += bytes.length
      if (size > limit) {
        return res.status(413).json({ error: `The attachment exceeds the ${configuredMb} MB upload limit.` })
      }
      chunks.push(bytes)
    }
    const data = Buffer.concat(chunks)
    if (data.length < 12 || !fits(data, ext)) {
      return res.status(400).json({ error: 'The file contents do not match its format.' })
    }
    const path = 'agenda/' + randomUUID() + '.' + ext
    const { error } = await supabaseAdmin()
      .storage.from('course-pdfs')
      .upload(path, data, { contentType: fileMimes[ext], upsert: false })
    if (error) throw error
    return res.status(201).json({ name, path })
  } catch {
    return res.status(503).json({ error: 'Attachment upload failed.' })
  }
}
