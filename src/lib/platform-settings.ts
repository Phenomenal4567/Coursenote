import type { NextApiResponse } from 'next'
import { supabaseAdmin } from './supabase'
import { DEFAULT_FEATURE_FLAGS, type PlatformFeatureFlags } from './features'

export { DEFAULT_FEATURE_FLAGS, type PlatformFeatureFlags }

export interface PlatformConfig {
  displayName: string
  platformDescription: string
  support: string
  defaultUniversity: string
  maintenance: boolean
  maintenanceMessage: string
  maintenanceReopensAt: string | null
  uploadMb: number
  hourlyLimit: number
  maxMessageLength: number
  helpAutoReply: string
  agendaAutoNotify: boolean
  features: PlatformFeatureFlags
  source: 'database' | 'fallback'
}

const DEFAULT_CONFIG: PlatformConfig = {
  displayName: 'MELNEST Campus',
  platformDescription: 'Everything campus. One place.',
  support: '',
  defaultUniversity: 'lasustech',
  maintenance: false,
  maintenanceMessage: 'MELNEST Campus is undergoing scheduled maintenance. Please check back shortly.',
  maintenanceReopensAt: null,
  uploadMb: 4,
  hourlyLimit: 12,
  maxMessageLength: 1800,
  helpAutoReply: '',
  agendaAutoNotify: true,
  features: { ...DEFAULT_FEATURE_FLAGS },
  source: 'fallback',
}

let cached: { config: PlatformConfig; loadedAt: number } | null = null
const CACHE_TTL_MS = 15_000

export function invalidatePlatformConfigCache() {
  cached = null
}

export function normalizeFeatureFlags(raw: unknown, row?: Record<string, unknown>): PlatformFeatureFlags {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const bool = (k: keyof PlatformFeatureFlags, fallback = true) =>
    typeof obj[k] === 'boolean' ? (obj[k] as boolean) : fallback

  return {
    materials: bool('materials', true),
    ads: typeof row?.ads === 'boolean' ? Boolean(row.ads) : bool('ads', true),
    agenda: bool('agenda', true),
    notifications: bool('notifications', true),
    helpRequests: bool('helpRequests', true),
    discussions: typeof row?.discussions === 'boolean' ? Boolean(row.discussions) : bool('discussions', true),
    polls: typeof row?.polls === 'boolean' ? Boolean(row.polls) : bool('polls', true),
    reactions: typeof row?.reactions === 'boolean' ? Boolean(row.reactions) : bool('reactions', true),
    replies: typeof row?.comments === 'boolean' ? Boolean(row.comments) : bool('replies', true),
    bookmarks: bool('bookmarks', true),
    downloadHistory: bool('downloadHistory', true),
  }
}

export async function loadPlatformConfig(bypassCache = false): Promise<PlatformConfig> {
  if (!bypassCache && cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    return cached.config
  }

  try {
    const { data, error } = await supabaseAdmin()
      .from('campus_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()

    if (error || !data) {
      return DEFAULT_CONFIG
    }

    const config: PlatformConfig = {
      displayName: typeof data.display_name === 'string' && data.display_name.trim() ? data.display_name.trim() : DEFAULT_CONFIG.displayName,
      platformDescription:
        typeof data.platform_description === 'string' && data.platform_description.trim()
          ? data.platform_description.trim()
          : DEFAULT_CONFIG.platformDescription,
      support: typeof data.support === 'string' ? data.support : '',
      defaultUniversity: typeof data.default_university === 'string' && data.default_university ? data.default_university : 'lasustech',
      maintenance: data.maintenance === true,
      maintenanceMessage:
        typeof data.maintenance_message === 'string' && data.maintenance_message.trim()
          ? data.maintenance_message.trim()
          : DEFAULT_CONFIG.maintenanceMessage,
      maintenanceReopensAt: data.maintenance_reopens_at ? String(data.maintenance_reopens_at) : null,
      uploadMb: Number(data.upload_mb || 4),
      hourlyLimit: Number(data.hourly_limit || 12),
      maxMessageLength: Number(data.max_message_length || 1800),
      helpAutoReply: typeof data.help_auto_reply === 'string' ? data.help_auto_reply : '',
      agendaAutoNotify: data.agenda_auto_notify !== false,
      features: normalizeFeatureFlags(data.feature_flags, data),
      source: 'database',
    }

    cached = { config, loadedAt: Date.now() }
    return config
  } catch {
    return DEFAULT_CONFIG
  }
}

/**
 * Enforces maintenance mode and feature flags strictly on student-facing APIs.
 * Returns true if the request is allowed to continue; writes 503/403 and returns false otherwise.
 */
export async function enforceStudentFeature(
  res: NextApiResponse,
  feature: keyof PlatformFeatureFlags,
  isStaff = false
): Promise<boolean> {
  if (isStaff) return true
  const config = await loadPlatformConfig()
  if (config.maintenance) {
    res.status(503).json({
      error: config.maintenanceMessage,
      maintenance: true,
      reopensAt: config.maintenanceReopensAt,
    })
    return false
  }
  if (!config.features[feature]) {
    res.status(403).json({
      error: 'This feature is temporarily disabled by campus administrators.',
      featureDisabled: feature,
    })
    return false
  }
  return true
}
