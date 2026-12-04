import type { NextApiRequest, NextApiResponse } from 'next'
import formidable from 'formidable'
import { readFile, unlink } from 'fs/promises'
import { randomUUID } from 'crypto'
import { supabaseAdmin } from '../../../lib/supabase'
import { campusDevice } from '../../../lib/campus-session'
import { verifyAdminToken } from '../../../lib/auth'
import { database, settings } from '../../../lib/campus-api'
import { notifyDevice } from '../../../lib/push-notifications'

export const config = { api: { bodyParser: false } }

function detectMime(bytes: Buffer): string | null {
  if (bytes.length < 12) return null
  if (bytes.subarray(0, 5).toString() === '%PDF-') return 'application/pdf'
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp'
  }
  return null
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const device = campusDevice(req, res)
  const sb = supabaseAdmin()
  const staff = req.query.admin === '1' && verifyAdminToken(req.cookies.admin_token || '')
  const id = req.query.id
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).end()

  try {
    let msgId = id
    let attachment: { message_id: string; path: string; name: string; mime: string } | null = null

    if (req.method === 'GET') {
      attachment = database(
        await sb.from('campus_attachments').select('message_id,path,name,mime').eq('id', id).maybeSingle()
      )
      if (!attachment) return res.status(404).end()
      msgId = attachment.message_id
    } else if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, GET')
      return res.status(405).end()
    }

    const message = database(await sb.from('campus_messages').select('request_id,staff').eq('id', msgId).maybeSingle())
    const thread =
      message &&
      database(
        await sb.from('campus_requests').select('id,reference,device,status').eq('id', message.request_id).maybeSingle()
      )

    if (!thread || (!staff && (thread.device !== device || thread.status === 'archived'))) {
      return res.status(404).end()
    }

    if (attachment) {
      const blob = database(await sb.storage.from('course-pdfs').download(attachment.path))
      if (!blob) return res.status(404).end()
      res.setHeader('Content-Type', attachment.mime)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
      res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(attachment.name))
      return res.send(Buffer.from(await blob.arrayBuffer()))
    }

    if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return res.status(403).end()
    if (!message || Boolean(staff) !== message.staff || ['archived', 'closed'].includes(thread.status)) {
      return res.status(403).end()
    }
    if (!database(await sb.rpc('campus_allow', { p_device: device, p_action: 'attachment', p_limit: 12 }))) {
      return res.status(429).end()
    }

    let uploadMb = 4
    try {
      const s = await settings()
      if (s?.upload_mb) uploadMb = Math.min(4, Math.max(1, Number(s.upload_mb)))
    } catch {
      /* default 4 MB */
    }

    const form = formidable({ maxFileSize: uploadMb * 1024 * 1024, maxFiles: 1, maxFields: 1, maxFieldsSize: 1024 })
    const [, files] = await form.parse(req)
    const file = files.file?.[0]
    if (!file) return res.status(400).json({ error: 'Select a PDF, PNG, JPEG, or WebP file.' })

    try {
      const bytes = await readFile(file.filepath)
      const mime = detectMime(bytes)
      if (!mime) return res.status(415).json({ error: 'Choose a PDF, PNG, JPEG, or WebP file.' })
      const path = 'help/' + thread.device + '/' + randomUUID()
      database(await sb.storage.from('course-pdfs').upload(path, bytes, { contentType: mime }))
      const cleanName = (file.originalFilename || 'attachment').slice(0, 160)
      const r = await sb.from('campus_attachments').insert({ message_id: msgId, path, name: cleanName, mime })
      if (r.error) {
        await sb.storage.from('course-pdfs').remove([path])
        throw new Error()
      }

      if (staff) {
        await notifyDevice(
          thread.device,
          `Attachment added to request #${thread.reference}`,
          `An administrator attached "${cleanName}" to your request.`,
          `/help?id=${thread.id}`,
          `help-file:${msgId}:${Date.now()}`
        )
      }

      return res.json({ ok: true })
    } finally {
      await unlink(file.filepath).catch(() => {})
    }
  } catch {
    return res.status(400).json({ error: 'File unavailable or exceeds the configured upload limit.' })
  }
}
