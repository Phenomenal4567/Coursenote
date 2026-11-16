import type { NextApiRequest, NextApiResponse } from 'next'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin, AgendaItem } from '../../../lib/supabase'

type ResponseData =
  | { ok: true; item?: AgendaItem; message?: string }
  | { error: string }

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ResponseData>
) {
  // 1. Verify admin session server-side for every request
  const token = req.cookies?.admin_token
  if (!token || !verifyAdminToken(token)) {
    return res.status(401).json({ error: 'Unauthorized. Admin session required.' })
  }

  const sb = supabaseAdmin()

  // ─── POST: Create or Update an Agenda Item ──────────────────────────────────
  if (req.method === 'POST') {
    const { id, title, message, event_date } = req.body || {}

    // Server-side validation
    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Title is required' })
    }
    if (title.trim().length > 200) {
      return res.status(400).json({ error: 'Title cannot exceed 200 characters' })
    }

    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Message is required' })
    }
    if (message.trim().length > 5000) {
      return res.status(400).json({ error: 'Message cannot exceed 5000 characters' })
    }

    let parsedEventDate: string | null = null
    if (event_date && typeof event_date === 'string' && event_date.trim()) {
      const d = new Date(event_date.trim())
      if (isNaN(d.getTime())) {
        return res.status(400).json({ error: 'Invalid event or deadline date and time' })
      }
      parsedEventDate = d.toISOString()
    }

    // Edit existing update
    if (id && typeof id === 'string') {
      const { data, error } = await sb
        .from('agenda_items')
        .update({
          title: title.trim(),
          message: message.trim(),
          event_date: parsedEventDate,
        })
        .eq('id', id)
        .select()
        .single()

      if (error) {
        return res.status(500).json({ error: error.message })
      }
      return res.status(200).json({
        ok: true,
        item: data as AgendaItem,
        message: 'Update corrected successfully',
      })
    }

    // Publish new update
    const { data, error } = await sb
      .from('agenda_items')
      .insert({
        title: title.trim(),
        message: message.trim(),
        event_date: parsedEventDate,
      })
      .select()
      .single()

    if (error) {
      return res.status(500).json({ error: error.message })
    }

    return res.status(201).json({
      ok: true,
      item: data as AgendaItem,
      message: 'Update published successfully',
    })
  }

  // ─── DELETE: Remove an Agenda Item ───────────────────────────────────────────
  if (req.method === 'DELETE') {
    const id = (req.query.id as string) || req.body?.id

    if (!id || typeof id !== 'string') {
      return res.status(400).json({ error: 'Missing agenda update id' })
    }

    const { error } = await sb.from('agenda_items').delete().eq('id', id)

    if (error) {
      return res.status(500).json({ error: error.message })
    }

    return res.status(200).json({ ok: true, message: 'Update deleted successfully' })
  }

  res.setHeader('Allow', ['POST', 'DELETE'])
  return res.status(405).json({ error: 'Method Not Allowed' })
}
