import type { NextApiRequest, NextApiResponse } from 'next'
import { verifyAdminToken } from '../../../lib/auth'
import { database, expectValue, field, RequestError } from '../../../lib/campus-api'
import { agendaAttachments, agendaCategory, dateValue, groups } from '../../../lib/agenda-publication'
import { supabaseAdmin } from '../../../lib/supabase'
import { dispatchAfterSave, logAdminAudit, pushChannel } from '../../../lib/push-notifications'
import { loadPlatformConfig } from '../../../lib/platform-settings'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store')
  if (!verifyAdminToken(req.cookies.admin_token || '')) {
    return res.status(401).json({ error: 'Admin sign-in required.' })
  }
  const sb = supabaseAdmin()
  try {
    const id = req.query.id || req.body?.id
    expectValue(!id || (typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)), 'Invalid agenda ID.')

    if (req.method === 'GET') {
      const page = Math.min(10000, Math.max(0, parseInt(String(req.query.page), 10) || 0))
      const items =
        database(
          await sb
            .from('agenda_items')
            .select('*')
            .order('created_at', { ascending: false })
            .range(page * 25, page * 25 + 25)
        ) || []
      return res.json({ items: items.slice(0, 25), more: items.length > 25 })
    }

    if (req.headers.origin) {
      expectValue(new URL(req.headers.origin).host === req.headers.host, 'Invalid origin.', 403)
    }

    if (req.method === 'DELETE') {
      expectValue(id, 'Missing agenda ID.')
      database(await sb.from('agenda_items').delete().eq('id', id))
      void logAdminAudit('agenda.delete', String(id))
      return res.json({ ok: true, message: 'Update deleted.' })
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST, DELETE')
      return res.status(405).end()
    }

    expectValue(req.headers['content-type']?.startsWith('application/json'), 'Send JSON.', 415)
    const b = req.body || {}

    const baseRow: Record<string, unknown> = {
      title: field(b.title, 200, 'title'),
      message: field(b.message, 5000, 'message'),
      event_date: dateValue(b.event_date),
    }

    const row: Record<string, unknown> = { ...baseRow }

    let current: { notification_revision?: number; publish_at?: string; expires_at?: string | null } | null = null
    if (id) {
      const curRes = await sb
        .from('agenda_items')
        .select('notification_revision,publish_at,expires_at')
        .eq('id', id)
        .maybeSingle()
      if (!curRes.error && curRes.data) {
        current = curRes.data
      }
    }

    if (b.category !== undefined) {
      row.category = agendaCategory(b.category)
    }
    if (b.publication_state !== undefined) {
      expectValue(['published', 'draft', 'archived'].includes(b.publication_state), 'Choose a publication status.')
      row.publication_state = b.publication_state
    }
    if (b.priority !== undefined) {
      expectValue(['normal', 'important', 'urgent'].includes(b.priority), 'Choose a priority.')
      row.priority = b.priority
    }
    if (b.publish_at !== undefined && b.publish_at !== null && b.publish_at !== '') {
      row.publish_at = dateValue(b.publish_at) || new Date().toISOString()
    }
    if (b.expires_at !== undefined) {
      row.expires_at = dateValue(b.expires_at)
    }
    const expiry = row.expires_at === undefined ? current?.expires_at : row.expires_at
    expectValue(
      !expiry ||
        Date.parse(String(expiry)) >
          Date.parse(String(row.publish_at || current?.publish_at || new Date().toISOString())),
      'Expiry must follow publication.'
    )
    if (b.pinned !== undefined) row.pinned = b.pinned === true
    if (b.audiences !== undefined) row.audiences = groups(b.audiences)
    if (b.attachments !== undefined) row.attachments = agendaAttachments(b.attachments)
    if (!id) row.push_channel = pushChannel()
    if (id && b.notify === true) {
      row.notification_revision = (current?.notification_revision || 0) + 1
    }

    if (!id && b.createId) {
      expectValue(typeof b.createId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(b.createId), 'Invalid publication reference.')
      row.id = b.createId
    }
    const table = sb.from('agenda_items')
    const saveQuery = id
      ? current?.notification_revision !== undefined
        ? table.update(row).eq('id', id).eq('notification_revision', current.notification_revision)
        : table.update(row).eq('id', id)
      : row.id ? table.upsert(row, { onConflict: 'id', ignoreDuplicates: true }) : table.insert(row)
    const saved = database(await saveQuery.select().maybeSingle())
    const item = saved || (!id && row.id ? database(await table.select().eq('id', row.id).single()) : null)
    expectValue(item, 'The agenda entry changed. Refresh before trying again.', 409)
    // Respect platform agendaAutoNotify setting (or explicit notify=false) on newly published items
    const config = await loadPlatformConfig()
    const shouldNotify = id
      ? b.notify === true
      : b.notify !== undefined
      ? b.notify === true
      : config.agendaAutoNotify

    if (!id && !shouldNotify && item?.id) {
      await sb.from('campus_notices').delete().eq('agenda_id', item.id)
    }

    void logAdminAudit(id ? 'agenda.update' : 'agenda.create', item?.id || null, {
      category: row.category || 'General information',
      publication_state: row.publication_state || 'published',
      priority: row.priority || 'normal',
      notify: shouldNotify,
    })

    // Only dispatch when published and notifications are desired (drafts/archived never trigger notifications)
    if (shouldNotify && row.publication_state !== 'draft' && row.publication_state !== 'archived') {
      await dispatchAfterSave()
    }

    return res.status(id ? 200 : 201).json({ ok: true, item, message: 'Agenda saved.' })
  } catch (e) {
    return res
      .status(e instanceof RequestError ? e.status : 503)
      .json({ error: e instanceof RequestError ? e.message : 'Could not save or load the agenda.' })
  }
}
