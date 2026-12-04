import { createHmac, timingSafeEqual } from 'crypto'
import type { NextApiRequest } from 'next'
import type { ServerResponse } from 'http'
import { serialize } from 'cookie'
import { isMissingRelationError, loadAcademicCatalogue, loadStudentProfile } from './academics-server'
import { activeWindow } from './campus-content'
import { campusDevice } from './campus-session'
import { getDownloadAccess } from './download-access'
import { supabaseAdmin } from './supabase'
import { matchesAudiences, normalizeAudienceGroups } from './targeting'
import {
  campaignImageUrl,
  normalizeCampaignTasks,
  type AdSettings,
  type CampaignRecord,
  type SyncedGrant,
  type UnifiedAccessState,
} from './campaigns'
import type { AcademicProfile } from './academics'

const GRANT_COOKIE = 'campus_grant'
const ONE_YEAR = 365 * 24 * 60 * 60

function hmacSecret(): string {
  return process.env.JWT_SECRET || 'melnest-campus-dev-fallback-secret'
}

function appendSetCookie(res: ServerResponse, cookieHeader: string) {
  const previous = res.getHeader('Set-Cookie')
  const list = Array.isArray(previous) ? previous.map(String) : previous ? [String(previous)] : []
  res.setHeader('Set-Cookie', [...list, cookieHeader])
}

export function signGrantToken(grant: SyncedGrant): string {
  const payload = Buffer.from(JSON.stringify(grant), 'utf8').toString('base64url')
  const sig = createHmac('sha256', hmacSecret()).update(`grant:${payload}`).digest('base64url')
  return `${payload}.${sig}`
}

export function verifyGrantToken(token: string | undefined | null): SyncedGrant | null {
  if (!token || typeof token !== 'string') return null
  const dot = token.indexOf('.')
  if (dot <= 0 || dot >= token.length - 1) return null
  const payload = token.slice(0, dot)
  const given = token.slice(dot + 1)
  const expected = createHmac('sha256', hmacSecret()).update(`grant:${payload}`).digest('base64url')
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SyncedGrant
    if (
      typeof parsed?.campaignId !== 'string' ||
      !Number.isInteger(parsed?.revision) ||
      typeof parsed?.grantedAt !== 'string' ||
      typeof parsed?.expiresAt !== 'string'
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function setGrantCookie(res: ServerResponse, grant: SyncedGrant) {
  appendSetCookie(
    res,
    serialize(GRANT_COOKIE, signGrantToken(grant), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: ONE_YEAR,
    })
  )
}

export function readGrantCookie(req: { cookies: Partial<Record<string, string>> }): SyncedGrant | null {
  return verifyGrantToken(req.cookies?.[GRANT_COOKIE])
}

export function isGrantValidForCampaign(
  grant: { revision: number; grantedAt: string | null; expiresAt: string | null } | null,
  campaign: Pick<CampaignRecord, 'revision'>,
  settings: AdSettings,
  nowMs = Date.now()
): boolean {
  if (!grant || !grant.expiresAt || !grant.grantedAt) return false
  if (grant.revision !== campaign.revision) return false
  if (Date.parse(grant.expiresAt) <= nowMs) return false
  if (settings.grant_cutoff && settings.grant_cutoff !== '-infinity') {
    const cutoffMs = Date.parse(settings.grant_cutoff)
    if (Number.isFinite(cutoffMs) && Date.parse(grant.grantedAt) < cutoffMs) return false
  }
  return true
}

export async function loadAdSettings(): Promise<{ settings: AdSettings; source: 'database' | 'fallback' }> {
  const sb = supabaseAdmin()
  const res = await sb
    .from('campus_settings')
    .select('ads,legacy_ad,retain_grants,grant_cutoff')
    .eq('id', 1)
    .maybeSingle()

  if (res.error) {
    if (isMissingRelationError(res.error)) {
      return {
        settings: { ads: true, legacy_ad: true, retain_grants: true, grant_cutoff: '-infinity' },
        source: 'fallback',
      }
    }
    throw new Error('Could not load advertisement settings.')
  }

  return {
    settings: {
      ads: res.data?.ads !== false,
      legacy_ad: res.data?.legacy_ad !== false,
      retain_grants: res.data?.retain_grants !== false,
      grant_cutoff: String(res.data?.grant_cutoff || '-infinity'),
    },
    source: 'database',
  }
}

export function mapCampaignRow(row: Record<string, unknown>): CampaignRecord {
  const audiences = normalizeAudienceGroups(row.audiences, row.audience)
  return {
    id: String(row.id),
    title: String(row.title || ''),
    description: String(row.description || ''),
    instructions: String(row.instructions || ''),
    image_path: typeof row.image_path === 'string' && row.image_path ? row.image_path : null,
    external_url: String(row.external_url || ''),
    tasks: normalizeCampaignTasks(row.tasks),
    audience: (row.audience && typeof row.audience === 'object' ? row.audience : {}) as CampaignRecord['audience'],
    audiences,
    starts_at: typeof row.starts_at === 'string' ? row.starts_at : null,
    ends_at: typeof row.ends_at === 'string' ? row.ends_at : null,
    enabled: row.enabled !== false,
    paused: row.paused === true,
    archived: row.archived === true,
    duration_minutes: Number(row.duration_minutes || 1440),
    revision: Number(row.revision || 1),
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  }
}

export async function findActiveCampaignForProfile(
  profile: AcademicProfile | null
): Promise<CampaignRecord | null> {
  const sb = supabaseAdmin()
  const res = await sb
    .from('campus_campaigns')
    .select('*')
    .eq('enabled', true)
    .eq('archived', false)
    .order('created_at', { ascending: false })
    .limit(50)

  if (res.error) {
    if (isMissingRelationError(res.error)) return null
    throw new Error('Could not load active advertisement campaigns.')
  }

  const now = Date.now()
  for (const raw of (res.data || []) as Record<string, unknown>[]) {
    const campaign = mapCampaignRow(raw)
    if (campaign.paused) continue
    if (!activeWindow(campaign.starts_at, campaign.ends_at, now)) continue
    if (matchesAudiences(campaign.audiences, profile)) {
      return campaign
    }
  }
  return null
}

/**
 * Unified server-side download/preview access resolver.
 * Never trusts client localStorage. Enforces:
 * 1. Global ads toggle (`campus_settings.ads`)
 * 2. Per-material exemption (`courses.protected === false`)
 * 3. Active targeted campaign (`campus_campaigns`) + server `campus_ad_progress` / HMAC-signed `campus_grant`
 * 4. Legacy EaseFlow fallback (`status_share_rewards`) when no campaign is active and `legacy_ad` is enabled
 */
export async function resolveDownloadAccess(
  req: NextApiRequest,
  res: ServerResponse,
  fileId?: string
): Promise<{ access: UnifiedAccessState; device: string; sessionId: string; profile: AcademicProfile | null }> {
  const checkedAt = new Date().toISOString()
  const device = campusDevice(req, res)
  const { catalogue } = await loadAcademicCatalogue()
  const { profile } = await loadStudentProfile(req, res, catalogue)
  const { settings, source } = await loadAdSettings()

  // Check per-material exemption when fileId is supplied
  if (fileId) {
    const sb = supabaseAdmin()
    const matRes = await sb.from('courses').select('id,protected').eq('id', fileId).maybeSingle()
    if (!matRes.error && matRes.data && matRes.data.protected === false) {
      return {
        access: {
          mode: 'open',
          adsEnabled: settings.ads,
          unlocked: true,
          exempt: true,
          expiresAt: null,
          checkedAt,
          step: 'copy',
        },
        device,
        sessionId: device.slice(0, 32),
        profile,
      }
    }
  }

  // Global ad system disabled -> immediate unrestricted access
  if (!settings.ads) {
    return {
      access: {
        mode: 'open',
        adsEnabled: false,
        unlocked: true,
        expiresAt: null,
        checkedAt,
        step: 'copy',
      },
      device,
      sessionId: device.slice(0, 32),
      profile,
    }
  }

  // Look for active targeted campaign (when platform tables exist)
  if (source === 'database') {
    const campaign = await findActiveCampaignForProfile(profile)
    if (campaign) {
      const sb = supabaseAdmin()
      const progRes = await sb
        .from('campus_ad_progress')
        .select('revision,step,completed_tasks,granted_at,expires_at')
        .eq('device', device)
        .eq('campaign_id', campaign.id)
        .maybeSingle()

      const dbRow = !progRes.error ? progRes.data : null
      const dbGrantValid = dbRow
        ? isGrantValidForCampaign(
            {
              revision: Number(dbRow.revision),
              grantedAt: dbRow.granted_at ? String(dbRow.granted_at) : null,
              expiresAt: dbRow.expires_at ? String(dbRow.expires_at) : null,
            },
            campaign,
            settings
          )
        : false

      let expiresAt: string | null = dbGrantValid && dbRow?.expires_at ? String(dbRow.expires_at) : null

      // Also check HMAC-signed grant cookie (used for paired devices or cookie persistence)
      if (!expiresAt) {
        const cookieGrant = readGrantCookie(req)
        if (
          cookieGrant &&
          cookieGrant.campaignId === campaign.id &&
          isGrantValidForCampaign(cookieGrant, campaign, settings)
        ) {
          expiresAt = cookieGrant.expiresAt
          // Re-sync into server progress table
          await sb.from('campus_ad_progress').upsert({
            device,
            campaign_id: campaign.id,
            revision: campaign.revision,
            step: campaign.tasks.length,
            completed_tasks: campaign.tasks.map(t => t.id),
            granted_at: cookieGrant.grantedAt,
            expires_at: cookieGrant.expiresAt,
          })
        }
      }

      const completedTaskIds: string[] =
        dbRow && Number(dbRow.revision) === campaign.revision && Array.isArray(dbRow.completed_tasks)
          ? (dbRow.completed_tasks as string[])
          : []

      return {
        access: {
          mode: 'campaign',
          adsEnabled: true,
          unlocked: Boolean(expiresAt),
          expiresAt,
          checkedAt,
          step: 'copy',
          campaign: {
            id: campaign.id,
            title: campaign.title,
            description: campaign.description,
            instructions: campaign.instructions,
            imageUrl: campaignImageUrl(campaign.image_path),
            externalUrl: campaign.external_url,
            tasks: campaign.tasks,
            durationMinutes: campaign.duration_minutes,
            revision: campaign.revision,
          },
          completedTaskIds,
        },
        device,
        sessionId: device.slice(0, 32),
        profile,
      }
    }

    if (!settings.legacy_ad) {
      return {
        access: {
          mode: 'open',
          adsEnabled: true,
          unlocked: true,
          expiresAt: null,
          checkedAt,
          step: 'copy',
        },
        device,
        sessionId: device.slice(0, 32),
        profile,
      }
    }
  }

  // Fallback to existing EaseFlow status_share_rewards mechanism
  const legacy = await getDownloadAccess(req)
  return {
    access: {
      mode: 'legacy',
      adsEnabled: true,
      unlocked: Boolean(legacy.access.expiresAt),
      expiresAt: legacy.access.expiresAt,
      checkedAt: legacy.access.checkedAt,
      step: legacy.access.step,
    },
    device,
    sessionId: legacy.sessionId,
    profile,
  }
}

export async function getActiveGrantForDevice(
  req: { cookies: Partial<Record<string, string>> },
  device: string
): Promise<SyncedGrant | null> {
  const cookieGrant = readGrantCookie(req)
  if (cookieGrant && Date.parse(cookieGrant.expiresAt) > Date.now()) {
    return cookieGrant
  }
  const sb = supabaseAdmin()
  const res = await sb
    .from('campus_ad_progress')
    .select('campaign_id,revision,granted_at,expires_at')
    .eq('device', device)
    .gt('expires_at', new Date().toISOString())
    .order('expires_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (res.error || !res.data || !res.data.granted_at || !res.data.expires_at) return null
  return {
    campaignId: String(res.data.campaign_id),
    revision: Number(res.data.revision),
    grantedAt: String(res.data.granted_at),
    expiresAt: String(res.data.expires_at),
  }
}

export async function applySyncedGrantToDevice(
  res: ServerResponse,
  device: string,
  grant: SyncedGrant | null
): Promise<void> {
  if (!grant || Date.parse(grant.expiresAt) <= Date.now()) return
  setGrantCookie(res, grant)
  const sb = supabaseAdmin()
  await sb
    .from('campus_ad_progress')
    .upsert({
      device,
      campaign_id: grant.campaignId,
      revision: grant.revision,
      step: 1,
      completed_tasks: [],
      granted_at: grant.grantedAt,
      expires_at: grant.expiresAt,
    })
    .then(() => {}, () => {})
}
