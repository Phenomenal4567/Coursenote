import { campusRoute, expectValue } from '../../../lib/campus-api'
import { resolveDownloadAccess, setGrantCookie } from '../../../lib/campaigns-server'
import { downloadIp } from '../../../lib/download-access'
import { rateLimit } from '../../../lib/rateLimit'
import { supabaseAdmin } from '../../../lib/supabase'

export default campusRoute(['GET', 'POST'], async (req, res) => {
  const { access, device, profile } = await resolveDownloadAccess(req, res)

  if (req.method === 'GET') {
    return res.json(access)
  }

  expectValue(
    rateLimit(`campaign-act:${device}:${downloadIp(req)}`, 120, 60 * 60 * 1000).allowed,
    'Too many requests. Please try again shortly.',
    429
  )

  const action = String(req.body?.action || '')
  expectValue(
    action === 'impression' || action === 'click' || action === 'complete_task',
    'Unknown campaign action.'
  )

  expectValue(
    access.mode === 'campaign' &&
      access.campaign &&
      access.campaign.id === req.body?.campaignId &&
      access.campaign.revision === Number(req.body?.revision),
    'This campaign has changed. Please reopen to refresh.',
    409
  )

  const sb = supabaseAdmin()

  if (action === 'impression' || action === 'click') {
    await sb.from('campus_ad_events').insert({
      campaign_id: access.campaign.id,
      kind: action,
      college_id: profile?.college_id || null,
      department_id: profile?.department_id || null,
      level: profile?.level || null,
    })
    return res.json({ ok: true })
  }

  if (action === 'complete_task') {
    const taskId = typeof req.body?.taskId === 'string' ? req.body.taskId.trim() : ''
    expectValue(taskId && taskId.length <= 64, 'Invalid campaign task.')

    const rpcRes = await sb.rpc('campus_ad_complete_task', {
      p_device: device,
      p_campaign: access.campaign.id,
      p_revision: access.campaign.revision,
      p_task_id: taskId,
      p_college: profile?.college_id || null,
      p_department: profile?.department_id || null,
      p_level: profile?.level || null,
    })
    expectValue(!rpcRes.error && rpcRes.data, 'Could not record task completion. Please refresh.', 409)

    const row = rpcRes.data as {
      completed_tasks?: string[]
      granted_at?: string | null
      expires_at?: string | null
    }

    const grantedAt = row.granted_at ? String(row.granted_at) : null
    const expiresAt = row.expires_at ? String(row.expires_at) : null
    const unlocked = Boolean(expiresAt && Date.parse(expiresAt) > Date.now())

    if (unlocked && grantedAt && expiresAt) {
      setGrantCookie(res, {
        campaignId: access.campaign.id,
        revision: access.campaign.revision,
        grantedAt,
        expiresAt,
      })
    }

    return res.json({
      mode: 'campaign',
      adsEnabled: true,
      unlocked,
      completedTaskIds: Array.isArray(row.completed_tasks) ? row.completed_tasks : [],
      expiresAt,
      checkedAt: new Date().toISOString(),
      step: 'copy',
      campaign: access.campaign,
    })
  }

  expectValue(false, 'Unknown campaign action.')
})
