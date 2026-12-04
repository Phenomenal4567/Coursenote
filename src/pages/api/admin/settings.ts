import { campusRoute, expectValue } from '../../../lib/campus-api'
import { supabaseAdmin } from '../../../lib/supabase'
import {
  DEFAULT_FEATURE_FLAGS,
  invalidatePlatformConfigCache,
  loadPlatformConfig,
  type PlatformFeatureFlags,
} from '../../../lib/platform-settings'
import { logAdminAudit } from '../../../lib/push-notifications'

const MISSING_CODES = new Set(['PGRST205', '42P01'])

export default campusRoute(
  ['GET', 'POST'],
  async (req, res) => {
    if (req.method === 'GET') {
      const config = await loadPlatformConfig(true)
      return res.json({ config, migrationPending: config.source === 'fallback' })
    }

    const b = req.body || {}
    const change: Record<string, unknown> = {}

    if (typeof b.displayName === 'string' && b.displayName.trim()) {
      change.display_name = b.displayName.trim().slice(0, 80)
    }
    if (typeof b.platformDescription === 'string') {
      change.platform_description = b.platformDescription.trim().slice(0, 240)
    }
    if (typeof b.support === 'string') {
      change.support = b.support.trim().slice(0, 300)
    }
    if (typeof b.defaultUniversity === 'string' && /^[a-z0-9_-]{2,64}$/i.test(b.defaultUniversity)) {
      change.default_university = b.defaultUniversity
    }
    if (typeof b.maintenance === 'boolean') {
      change.maintenance = b.maintenance
    }
    if (typeof b.maintenanceMessage === 'string') {
      change.maintenance_message = b.maintenanceMessage.trim().slice(0, 500)
    }
    if ('maintenanceReopensAt' in b) {
      if (!b.maintenanceReopensAt) change.maintenance_reopens_at = null
      else {
        expectValue(Number.isFinite(Date.parse(String(b.maintenanceReopensAt))), 'Invalid reopening time.')
        change.maintenance_reopens_at = new Date(String(b.maintenanceReopensAt)).toISOString()
      }
    }
    if ('uploadMb' in b) {
      const n = Number(b.uploadMb)
      expectValue(Number.isInteger(n) && n >= 1 && n <= 4, 'Attachment upload limit must be 1–4 MB.')
      change.upload_mb = n
    }
    if ('hourlyLimit' in b) {
      const n = Number(b.hourlyLimit)
      expectValue(Number.isInteger(n) && n >= 1 && n <= 100, 'Hourly limit must be 1–100.')
      change.hourly_limit = n
    }
    if ('maxMessageLength' in b) {
      const n = Number(b.maxMessageLength)
      expectValue(Number.isInteger(n) && n >= 100 && n <= 5000, 'Max message length must be 100–5000.')
      change.max_message_length = n
    }
    if (typeof b.helpAutoReply === 'string') {
      change.help_auto_reply = b.helpAutoReply.trim().slice(0, 1000)
    }
    if (typeof b.agendaAutoNotify === 'boolean') {
      change.agenda_auto_notify = b.agendaAutoNotify
    }

    if (b.features && typeof b.features === 'object') {
      const nextFlags: PlatformFeatureFlags = { ...DEFAULT_FEATURE_FLAGS }
      for (const k of Object.keys(DEFAULT_FEATURE_FLAGS) as Array<keyof PlatformFeatureFlags>) {
        if (typeof b.features[k] === 'boolean') nextFlags[k] = b.features[k]
      }
      change.feature_flags = nextFlags
      // Keep synchronized with dedicated columns so every backend check stays consistent
      change.ads = nextFlags.ads
      change.discussions = nextFlags.discussions
      change.polls = nextFlags.polls
      change.reactions = nextFlags.reactions
      change.comments = nextFlags.replies
      change.voice = nextFlags.discussions || nextFlags.polls
    }

    const upd = await supabaseAdmin().from('campus_settings').update(change).eq('id', 1)
    if (upd.error) {
      if (MISSING_CODES.has((upd.error as { code?: string }).code || '')) {
        return res.status(503).json({
          error: 'Apply prisma/campus-platform.sql in Supabase SQL Editor first to persist platform settings.',
        })
      }
      return res.status(500).json({ error: 'Could not save platform settings.' })
    }

    invalidatePlatformConfigCache()
    void logAdminAudit(
      'maintenance' in change ? 'settings.maintenance_or_config' : 'settings.update',
      '1',
      { keys: Object.keys(change), maintenance: change.maintenance }
    )
    const config = await loadPlatformConfig(true)
    return res.json({ ok: true, config })
  },
  true
)
