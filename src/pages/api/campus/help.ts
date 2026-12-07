import { campusRoute, database, expectValue, field, profileFor } from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import { requestCategories, requestStates } from '../../../lib/campus-content'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin } from '../../../lib/supabase'
import { logAdminAudit, notifyDevice } from '../../../lib/push-notifications'
import { enforceStudentFeature, loadPlatformConfig } from '../../../lib/platform-settings'

const MISSING_CODES = new Set(['PGRST202', 'PGRST205', '42883', '42P01'])

function isMissingSchema(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  if (err.code && MISSING_CODES.has(err.code)) return true
  const msg = (err.message || '').toLowerCase()
  return msg.includes('does not exist') || msg.includes('could not find')
}

export default campusRoute(['GET', 'POST', 'DELETE'], async (req, res) => {
  const device = campusDevice(req, res)
  const sb = supabaseAdmin()
  const staff = req.query.admin === '1'
  if (staff) {
    expectValue(verifyAdminToken(req.cookies.admin_token || ''), 'Admin sign-in required.', 401)
  } else if (!(await enforceStudentFeature(res, 'helpRequests', false))) {
    return
  }

  const studentCols = 'id,reference,subject,category,status,student_unread,created_at,updated_at'
  const adminCols =
    'id,reference,subject,category,status,audience,admin_notes,admin_unread,student_unread,first_response_at,created_at,updated_at'

  const base = () => {
    const q = sb.from('campus_requests').select(staff ? adminCols : studentCols)
    return staff ? q : q.eq('device', device).neq('status', 'archived')
  }

  const id = req.method === 'GET' || req.method === 'DELETE' ? req.query.id : req.body?.id

  if (req.method === 'GET') {
    // Summary-only mode for badges on Student / Admin Dashboard
    if (req.query.summary === '1') {
      const q = staff
        ? sb.from('campus_requests').select('id', { count: 'exact', head: true }).eq('admin_unread', true).neq('status', 'archived')
        : sb.from('campus_requests').select('id', { count: 'exact', head: true }).eq('device', device).eq('student_unread', true).neq('status', 'archived')
      const r = await q
      if (isMissingSchema(r.error)) return res.json({ unreadCount: 0, migrationPending: true })
      return res.json({ unreadCount: r.count || 0 })
    }

    if (typeof id === 'string' && id) {
      expectValue(/^[0-9a-f-]{36}$/i.test(id), 'Invalid request ID.')
      const threadRes = await base().eq('id', id).maybeSingle()
      if (isMissingSchema(threadRes.error)) {
        return res.status(404).json({ error: 'Request unavailable.' })
      }
      const thread = database(threadRes) as Record<string, unknown> | null
      expectValue(thread, 'Request unavailable.', 404)

      const messages =
        database(
          await sb
            .from('campus_messages')
            .select('id,staff,body,created_at,campus_attachments(id,name)')
            .eq('request_id', id)
            .order('created_at')
            .limit(500)
        ) || []

      // Mark read for the viewer
      const patch = staff ? { admin_unread: false } : { student_unread: false }
      await sb.from('campus_requests').update(patch).eq('id', id)

      return res.json({ thread: { ...(thread || {}), ...(staff ? { admin_unread: false } : { student_unread: false }) }, messages })
    }

    let q = base()
    if (typeof req.query.status === 'string' && req.query.status) {
      q = q.eq('status', req.query.status)
    }
    if (typeof req.query.category === 'string' && req.query.category) {
      q = q.eq('category', req.query.category)
    }
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const rawQ = req.query.q.trim().replace(/^#/, '')
      if (/^\d+$/.test(rawQ)) {
        q = q.eq('reference', Number(rawQ))
      } else {
        q = q.ilike('subject', '%' + rawQ.slice(0, 100) + '%')
      }
    }
    if (staff) {
      if (typeof req.query.from === 'string' && Number.isFinite(Date.parse(req.query.from))) {
        q = q.gte('created_at', new Date(req.query.from).toISOString())
      }
      if (typeof req.query.to === 'string' && Number.isFinite(Date.parse(req.query.to))) {
        q = q.lte('created_at', new Date(req.query.to).toISOString())
      }
      const audFilter: Record<string, string> = {}
      if (typeof req.query.college_id === 'string' && req.query.college_id) audFilter.college_id = req.query.college_id
      if (typeof req.query.department_id === 'string' && req.query.department_id) audFilter.department_id = req.query.department_id
      if (typeof req.query.level === 'string' && req.query.level) audFilter.level = req.query.level
      if (Object.keys(audFilter).length > 0) {
        q = q.contains('audience', audFilter)
      }
    }

    const page = Math.max(0, parseInt(String(req.query.page), 10) || 0)
    const listRes = await q.order('updated_at', { ascending: false }).range(page * 30, page * 30 + 29)
    if (isMissingSchema(listRes.error)) {
      return res.json({ items: [], unreadCount: 0, analytics: null, migrationPending: true })
    }
    const items = database(listRes) || []

    let analytics: Record<string, unknown> | null = null
    let unreadCount = 0

    if (staff) {
      const allRes = await sb
        .from('campus_requests')
        .select('status,category,admin_unread,created_at,first_response_at')
        .limit(2000)
      if (!allRes.error && allRes.data) {
        const rows = allRes.data
        const catCounts: Record<string, number> = {}
        let responseMinsSum = 0
        let responseCount = 0
        let pending = 0
        let inProgress = 0
        let awaitingStudent = 0
        let resolved = 0
        let closed = 0

        for (const r of rows) {
          if (r.admin_unread && r.status !== 'archived') unreadCount++
          if (r.status === 'pending') pending++
          else if (r.status === 'in progress') inProgress++
          else if (r.status === 'awaiting student') awaitingStudent++
          else if (r.status === 'resolved') resolved++
          else if (r.status === 'closed') closed++
          catCounts[r.category] = (catCounts[r.category] || 0) + 1
          if (r.first_response_at && r.created_at) {
            const diff = (Date.parse(r.first_response_at) - Date.parse(r.created_at)) / 60000
            if (Number.isFinite(diff) && diff >= 0) {
              responseMinsSum += diff
              responseCount++
            }
          }
        }
        const topCategories = Object.entries(catCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([category, count]) => ({ category, count }))

        analytics = {
          total: rows.length,
          pending,
          inProgress,
          awaitingStudent,
          resolved,
          closed,
          avgResponseMinutes: responseCount > 0 ? Math.round(responseMinsSum / responseCount) : null,
          topCategories,
        }
      }
    } else {
      unreadCount = items.filter((r: any) => r.student_unread).length
    }

    return res.json({ items, unreadCount, analytics, migrationPending: false })
  }

  if (req.method === 'DELETE') {
    expectValue(staff, 'Admin sign-in required.', 401)
    expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid request ID.')
    database(await sb.from('campus_requests').delete().eq('id', id))
    void logAdminAudit('help.delete', id)
    return res.json({ ok: true })
  }

  if (!staff) {
    const allowRes = await sb.rpc('campus_allow', { p_device: device, p_action: 'help', p_limit: 20 })
    if (isMissingSchema(allowRes.error)) {
      return res.status(503).json({ error: 'Help & Requests database tables are not initialized yet.' })
    }
    expectValue(database(allowRes), 'Hourly request limit reached. Please try again later.', 429)
  }

  const { action, category, subject, body, status, admin_notes } = req.body || {}

  if (action === 'create' && !staff) {
    expectValue(requestCategories.includes(category), 'Choose a category.')
    const cleanSubject = field(subject, 180, 'subject')
    const cleanBody = field(body, 4000, 'message')
    const createdId = database(
      await sb.rpc('campus_request_open', {
        p_device: device,
        p_category: category,
        p_subject: cleanSubject,
        p_body: cleanBody,
      })
    )
    const [profile, platformCfg] = await Promise.all([profileFor(device), loadPlatformConfig()])
    const audienceSnap: Record<string, string> = {}
    if (profile?.university_id) audienceSnap.university_id = profile.university_id
    if (profile?.college_id) audienceSnap.college_id = profile.college_id
    if (profile?.department_id) audienceSnap.department_id = profile.department_id
    if (profile?.programme_id) audienceSnap.programme_id = profile.programme_id
    if (profile?.level) audienceSnap.level = profile.level

    const autoReply = platformCfg.helpAutoReply.trim()
    if (autoReply) {
      await sb.from('campus_messages').insert({
        request_id: createdId,
        staff: true,
        body: autoReply,
      })
    }

    await sb
      .from('campus_requests')
      .update({
        audience: audienceSnap,
        admin_unread: true,
        student_unread: Boolean(autoReply),
      })
      .eq('id', createdId)

    void logAdminAudit('help.student_submitted', String(createdId), { category })
    return res.status(201).json({ id: createdId })
  }

  expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid request ID.')
  const thread = database(await base().eq('id', id).maybeSingle()) as any
  expectValue(thread, 'Request unavailable.', 404)

  if (action === 'update' && staff) {
    const nextStatus = status || thread.status
    const nextCategory = category || thread.category
    expectValue(
      (requestStates as readonly string[]).includes(nextStatus) && requestCategories.includes(nextCategory),
      'Invalid request details.'
    )
    const patch: Record<string, unknown> = {
      status: nextStatus,
      category: nextCategory,
      updated_at: new Date().toISOString(),
    }
    if (typeof admin_notes === 'string') {
      patch.admin_notes = admin_notes.slice(0, 4000)
    }
    const statusChanged = nextStatus !== thread.status
    if (statusChanged && nextStatus !== 'archived') {
      patch.student_unread = true
    }

    database(await sb.from('campus_requests').update(patch).eq('id', id))
    void logAdminAudit('help.update', id, { status: nextStatus, category: nextCategory })

    if (statusChanged && nextStatus !== 'archived') {
      const owner = database(await sb.from('campus_requests').select('device').eq('id', id).single()) as {
        device: string
      } | null
      if (owner?.device) {
        const label =
          nextStatus === 'resolved'
            ? `Request #${thread.reference} resolved`
            : `Request #${thread.reference} updated to ${nextStatus}`
        await notifyDevice(
          owner.device,
          label,
          'Open Help & Requests to view your updated request status.',
          `/help?id=${id}`,
          `help-status:${id}:${nextStatus}:${Date.now()}`
        )
      }
    }
    return res.json({ ok: true })
  }

  if (action === 'reply') {
    expectValue(!['archived', 'closed'].includes(thread.status), 'Conversation is closed.', 409)
    const mid = database(
      await sb.rpc('campus_reply', {
        p_device: device,
        p_staff: staff,
        p_request: id,
        p_body: field(body, 4000, 'message'),
      })
    )

    if (staff) {
      const patch: Record<string, unknown> = {
        student_unread: true,
        admin_unread: false,
        updated_at: new Date().toISOString(),
      }
      if (!thread.first_response_at) patch.first_response_at = new Date().toISOString()
      if (thread.status === 'pending') patch.status = 'in progress'
      await sb.from('campus_requests').update(patch).eq('id', id)

      const owner = database(await sb.from('campus_requests').select('device').eq('id', id).single()) as {
        device: string
      } | null
      if (owner?.device) {
        await notifyDevice(
          owner.device,
          `Reply to request #${thread.reference}`,
          'Open Help & Requests to read the private administrator reply.',
          `/help?id=${id}`,
          `help:${mid}`
        )
      }
    } else {
      const patch: Record<string, unknown> = {
        admin_unread: true,
        student_unread: false,
        updated_at: new Date().toISOString(),
      }
      if (thread.status === 'awaiting student') patch.status = 'in progress'
      await sb.from('campus_requests').update(patch).eq('id', id)
    }

    return res.json({ id, messageId: mid })
  }

  expectValue(false, 'Unknown Help & Requests action.')
})
