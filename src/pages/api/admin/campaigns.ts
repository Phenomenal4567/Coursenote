import type { NextApiResponse } from 'next'
import { supabaseAdmin } from '../../../lib/supabase'
import { campusRoute } from '../../../lib/campus-api'
import {
  normalizeCampaignTasks,
  type AdSettings,
  type CampaignMetricRow,
  type CampaignRecord,
  type GroupMetricRow,
} from '../../../lib/campaigns'
import { loadAdSettings } from '../../../lib/campaigns-server'
import { normalizeAudienceGroups } from '../../../lib/targeting'
import { invalidatePlatformConfigCache, loadPlatformConfig } from '../../../lib/platform-settings'
import { logAdminAudit } from '../../../lib/push-notifications'

function fail(res: NextApiResponse, status: number, error: string) {
  return res.status(status).json({ error })
}

const MISSING_TABLE_CODES = new Set(['PGRST205', '42P01', '42883'])

function isMissingSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  if (err.code && MISSING_TABLE_CODES.has(err.code)) return true
  const msg = (err.message || '').toLowerCase()
  return (
    msg.includes('could not find the table') ||
    msg.includes('does not exist') ||
    msg.includes('could not find the function')
  )
}

function validateOptionalUrl(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.trim() : ''
  if (!s) return ''
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return u.toString()
  } catch {
    return null
  }
}

function validateOptionalIso(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw !== 'string') return undefined
  const ms = Date.parse(raw)
  if (!Number.isFinite(ms)) return undefined
  return new Date(ms).toISOString()
}

export default campusRoute(
  ['GET', 'POST', 'DELETE'],
  async (req, res) => {
    const sb = supabaseAdmin()

    if (req.method === 'GET') {
      const { settings } = await loadAdSettings()

      const { data: rows, error: listErr } = await sb
        .from('campus_campaigns')
        .select('*')
        .order('created_at', { ascending: false })

      if (listErr) {
        if (isMissingSchemaError(listErr)) {
          return res.status(200).json({
            settings,
            campaigns: [],
            analytics: null,
            source: 'fallback',
            migrationRequired: true,
          })
        }
        return fail(res, 500, 'Could not load advertisement campaigns')
      }

      const campaigns: CampaignRecord[] = (rows || []).map(row => {
        const audiences = normalizeAudienceGroups(row.audiences, row.audience)
        return {
          ...row,
          description: row.description || '',
          instructions: row.instructions || '',
          external_url: row.external_url || '',
          paused: Boolean(row.paused),
          archived: Boolean(row.archived),
          enabled: row.enabled !== false,
          audiences,
          audience: audiences[0] || {},
          tasks: normalizeCampaignTasks(row.tasks),
        } as CampaignRecord
      })

      const nowMs = Date.now()
      const activeCampaignsCount = campaigns.filter(
        c =>
          c.enabled &&
          !c.paused &&
          !c.archived &&
          (!c.starts_at || Date.parse(c.starts_at) <= nowMs) &&
          (!c.ends_at || Date.parse(c.ends_at) > nowMs)
      ).length

      const { data: summaryData, error: summaryErr } = await sb.rpc('campus_ad_summary')
      let analytics = null
      if (!summaryErr && summaryData && typeof summaryData === 'object') {
        const rawSummary = summaryData as {
          campaigns?: CampaignMetricRow[]
          groups?: GroupMetricRow[]
          by_group?: GroupMetricRow[]
        }
        const campaignMetrics = Array.isArray(rawSummary.campaigns) ? rawSummary.campaigns : []
        const groupMetrics = Array.isArray(rawSummary.groups)
          ? rawSummary.groups
          : Array.isArray(rawSummary.by_group)
          ? rawSummary.by_group
          : []

        const totals = campaignMetrics.reduce(
          (acc, row) => {
            acc.impressions += Number(row.impressions || 0)
            acc.clicks += Number(row.clicks || 0)
            acc.task_completions += Number(row.task_completions || 0)
            acc.grants_issued += Number(row.grants_issued || 0)
            acc.active_grants += Number(row.active_grants || 0)
            acc.expired_grants += Number(row.expired_grants || 0)
            return acc
          },
          {
            impressions: 0,
            clicks: 0,
            task_completions: 0,
            grants_issued: 0,
            active_grants: 0,
            expired_grants: 0,
          }
        )

        analytics = {
          active_campaigns: activeCampaignsCount,
          ...totals,
          campaigns: campaignMetrics,
          by_group: groupMetrics,
        }
      }

      return res.status(200).json({
        settings,
        campaigns,
        analytics,
        source: 'supabase',
        migrationRequired: false,
      })
    }

    if (req.method === 'POST') {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
      const action = typeof body.action === 'string' ? body.action : ''

      if (action === 'settings') {
        const [{ settings: current }, platformCfg] = await Promise.all([
          loadAdSettings(),
          loadPlatformConfig(true),
        ])
        const nextAds = typeof body.ads === 'boolean' ? body.ads : current.ads
        const nextLegacy = typeof body.legacy_ad === 'boolean' ? body.legacy_ad : current.legacy_ad
        const nextRetain = typeof body.retain_grants === 'boolean' ? body.retain_grants : current.retain_grants
        const resetExistingGrants = body.resetExistingGrants === true

        const nextValue: AdSettings = {
          ads: nextAds,
          legacy_ad: nextLegacy,
          retain_grants: nextRetain,
          grant_cutoff: resetExistingGrants ? new Date().toISOString() : current.grant_cutoff,
        }

        const nextFeatureFlags = { ...platformCfg.features, ads: nextAds }

        const { error } = await sb
          .from('campus_settings')
          .update({
            ads: nextValue.ads,
            legacy_ad: nextValue.legacy_ad,
            retain_grants: nextValue.retain_grants,
            grant_cutoff: nextValue.grant_cutoff,
            feature_flags: nextFeatureFlags,
          })
          .eq('id', 1)

        if (error) {
          if (isMissingSchemaError(error)) {
            return fail(
              res,
              503,
              'Advertisement tables are not yet initialized in Supabase. Apply prisma/campus-platform.sql first.'
            )
          }
          return fail(res, 500, 'Could not save advertisement settings')
        }

        invalidatePlatformConfigCache()
        void logAdminAudit('campus_campaigns.settings', '1', {
          ads: nextValue.ads,
          legacy_ad: nextValue.legacy_ad,
          resetExistingGrants,
        })

        return res.status(200).json({ ok: true, settings: nextValue })
      }

      if (action === 'pause' || action === 'resume' || action === 'archive' || action === 'unarchive') {
        const id = typeof body.id === 'string' ? body.id.trim() : ''
        if (!id) return fail(res, 400, 'Campaign ID is required')

        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
        if (action === 'pause') patch.paused = true
        if (action === 'resume') {
          patch.paused = false
          patch.enabled = true
        }
        if (action === 'archive') {
          patch.archived = true
          patch.enabled = false
        }
        if (action === 'unarchive') {
          patch.archived = false
          patch.enabled = true
        }

        const { data, error } = await sb
          .from('campus_campaigns')
          .update(patch)
          .eq('id', id)
          .select('*')
          .single()

        if (error || !data) {
          if (isMissingSchemaError(error)) {
            return fail(res, 503, 'Apply prisma/campus-platform.sql in Supabase first.')
          }
          return fail(res, 404, 'Campaign not found')
        }
        void logAdminAudit(`campus_campaigns.${action}`, id)
        return res.status(200).json({ ok: true, campaign: data })
      }

      if (action === 'save_campaign') {
        const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : null
        const title = typeof body.title === 'string' ? body.title.trim() : ''
        const description = typeof body.description === 'string' ? body.description.trim() : ''
        const instructions = typeof body.instructions === 'string' ? body.instructions.trim() : ''
        const imagePathRaw = typeof body.image_path === 'string' ? body.image_path.trim() : ''
        const imagePath = imagePathRaw ? imagePathRaw : null

        if (title.length < 2 || title.length > 140) {
          return fail(res, 400, 'Campaign title must be between 2 and 140 characters')
        }
        if (imagePath && (!imagePath.startsWith('campaigns/') || imagePath.includes('..'))) {
          return fail(res, 400, 'Invalid flyer image path')
        }

        const externalUrl = validateOptionalUrl(body.external_url)
        if (externalUrl === null) {
          return fail(res, 400, 'External website link must start with http:// or https://')
        }

        const tasks = normalizeCampaignTasks(body.tasks)
        if (tasks.length === 0 || tasks.length > 20) {
          return fail(res, 400, 'Add between 1 and 20 campaign tasks')
        }
        for (const task of tasks) {
          if (task.url) {
            const validTaskUrl = validateOptionalUrl(task.url)
            if (validTaskUrl === null) {
              return fail(res, 400, `Task "${task.label}" has an invalid URL`)
            }
            task.url = validTaskUrl
          }
        }

        const durationMinutes = Math.round(Number(body.duration_minutes))
        if (!Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 525600) {
          return fail(res, 400, 'Access duration must be between 1 minute and 365 days')
        }

        const startsAt = validateOptionalIso(body.starts_at)
        const endsAt = validateOptionalIso(body.ends_at)
        if (startsAt === undefined || endsAt === undefined) {
          return fail(res, 400, 'Invalid start or expiration date')
        }
        if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
          return fail(res, 400, 'Expiration date must be after start date')
        }

        const audiences = normalizeAudienceGroups(body.audiences, body.audience)
        const enabled = body.enabled !== false
        const paused = body.paused === true
        const archived = body.archived === true

        const payload: Record<string, unknown> = {
          title,
          description,
          instructions,
          image_path: imagePath,
          external_url: externalUrl,
          tasks,
          audience: audiences[0] || {},
          audiences,
          starts_at: startsAt,
          ends_at: endsAt,
          enabled,
          paused,
          archived,
          duration_minutes: durationMinutes,
          updated_at: new Date().toISOString(),
        }

        if (id) {
          const { data: existing } = await sb
            .from('campus_campaigns')
            .select('revision, tasks')
            .eq('id', id)
            .maybeSingle()

          const prevRequired = normalizeCampaignTasks(existing?.tasks)
            .filter(t => t.required)
            .map(t => `${t.id}:${t.kind}`)
            .join(',')
          const nextRequired = tasks
            .filter(t => t.required)
            .map(t => `${t.id}:${t.kind}`)
            .join(',')

          if (existing && prevRequired !== nextRequired) {
            payload.revision = (existing.revision || 1) + 1
          }

          const { data, error } = await sb
            .from('campus_campaigns')
            .update(payload)
            .eq('id', id)
            .select('*')
            .single()

          if (error || !data) {
            if (isMissingSchemaError(error)) {
              return fail(res, 503, 'Apply prisma/campus-platform.sql in Supabase first.')
            }
            return fail(res, 500, 'Could not update campaign')
          }

          void logAdminAudit('campus_campaigns.update', id, { title, durationMinutes })
          return res.status(200).json({ ok: true, campaign: data })
        }

        const { data, error } = await sb
          .from('campus_campaigns')
          .insert(payload)
          .select('*')
          .single()

        if (error || !data) {
          if (isMissingSchemaError(error)) {
            return fail(res, 503, 'Apply prisma/campus-platform.sql in Supabase first.')
          }
          return fail(res, 500, 'Could not create campaign')
        }

        void logAdminAudit('campus_campaigns.create', String(data.id), { title, durationMinutes })
        return res.status(201).json({ ok: true, campaign: data })
      }

      return fail(res, 400, 'Unsupported action')
    }

    if (req.method === 'DELETE') {
      const id =
        (typeof req.query.id === 'string' && req.query.id.trim()) ||
        (typeof req.body?.id === 'string' && req.body.id.trim()) ||
        ''
      if (!id) return fail(res, 400, 'Campaign ID is required')

      const { data: existing } = await sb
        .from('campus_campaigns')
        .select('image_path')
        .eq('id', id)
        .maybeSingle()

      const { error } = await sb.from('campus_campaigns').delete().eq('id', id)
      if (error) {
        if (isMissingSchemaError(error)) {
          return fail(res, 503, 'Apply prisma/campus-platform.sql in Supabase first.')
        }
        return fail(res, 500, 'Could not delete campaign')
      }

      if (existing?.image_path && typeof existing.image_path === 'string' && existing.image_path.startsWith('campaigns/')) {
        await sb.storage.from('course-pdfs').remove([existing.image_path]).catch(() => {})
      }

      void logAdminAudit('campus_campaigns.delete', id)
      return res.status(200).json({ ok: true })
    }
  },
  true
)
