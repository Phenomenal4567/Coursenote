import type { NextApiRequest, NextApiResponse } from 'next'
import { randomUUID } from 'crypto'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin } from '../../../lib/supabase'

export const config = { api: { bodyParser: false } }

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const IMAGE_MIMES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

function verifyImageMagicBytes(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false
  if (ext === 'png') return buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
  if (ext === 'jpg' || ext === 'jpeg') return buf.subarray(0, 3).toString('hex') === 'ffd8ff'
  if (ext === 'webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP'
  }
  return false
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const sb = supabaseAdmin()

  if (req.method === 'GET') {
    const pathParam = typeof req.query.path === 'string' ? req.query.path : ''
    if (!/^campaigns\/[0-9a-f-]{36}\.(png|jpe?g|webp)$/i.test(pathParam)) {
      return res.status(400).json({ error: 'Invalid campaign image path.' })
    }
    const ext = pathParam.split('.').pop()!.toLowerCase()
    const { data, error } = await sb.storage.from('course-pdfs').download(pathParam)
    if (error || !data) return res.status(404).end()

    res.setHeader('Content-Type', IMAGE_MIMES[ext] || 'application/octet-stream')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'public, max-age=3600')
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="MELNEST-Campus-Flyer.${ext}"`)
    }
    return res.end(Buffer.from(await data.arrayBuffer()))
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).end()
  }

  res.setHeader('Cache-Control', 'private, no-store')
  if (!verifyAdminToken(req.cookies.admin_token || '')) {
    return res.status(401).json({ error: 'Admin sign-in required.' })
  }
  if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
    return res.status(403).json({ error: 'Invalid origin.' })
  }

  const name = typeof req.query.name === 'string' ? req.query.name.trim() : 'flyer.jpg'
  const ext = (name.split('.').pop() || '').toLowerCase()
  if (!(ext in IMAGE_MIMES)) {
    return res.status(400).json({ error: 'Upload a PNG, JPEG, or WebP promotional image.' })
  }

  try {
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of req) {
      const b = Buffer.from(chunk)
      total += b.length
      if (total > MAX_IMAGE_BYTES) {
        return res.status(413).json({ error: 'Promotional image must be 5 MB or smaller.' })
      }
      chunks.push(b)
    }
    const data = Buffer.concat(chunks)
    if (!verifyImageMagicBytes(data, ext)) {
      return res.status(400).json({ error: 'Image file contents do not match its extension.' })
    }

    const storagePath = `campaigns/${randomUUID()}.${ext}`
    const { error } = await sb.storage.from('course-pdfs').upload(storagePath, data, {
      contentType: IMAGE_MIMES[ext],
      upsert: false,
    })
    if (error) throw error

    return res.status(201).json({
      path: storagePath,
      url: `/api/campus/campaign-image?path=${encodeURIComponent(storagePath)}`,
    })
  } catch {
    return res.status(503).json({ error: 'Could not upload campaign image. Please try again.' })
  }
}
