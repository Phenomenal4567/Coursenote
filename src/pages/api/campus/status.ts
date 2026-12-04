import { campusRoute } from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import { loadPlatformConfig } from '../../../lib/platform-settings'
import { supabaseAdmin } from '../../../lib/supabase'

export default campusRoute(['GET', 'POST'], async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store')
  const device = campusDevice(req, res)

  if (req.method === 'POST') {
    // Non-invasive activity & opt-in PWA install heartbeat
    const patch: Record<string, unknown> = { last_active_at: new Date().toISOString() }
    if (req.body?.pwaInstalled === true) patch.pwa_installed = true
    try {
      await supabaseAdmin().from('campus_profiles').update(patch).eq('id', device)
    } catch {
      /* Pre-migration safe */
    }
    return res.json({ ok: true })
  }

  // Opportunistically record anonymous profile activity without blocking response
  void Promise.resolve(
    supabaseAdmin()
      .from('campus_profiles')
      .update({ last_active_at: new Date().toISOString() })
      .eq('id', device)
  ).catch(() => {})

  const config = await loadPlatformConfig()
  return res.json({
    displayName: config.displayName,
    description: config.platformDescription,
    support: config.support,
    defaultUniversity: config.defaultUniversity,
    maintenance: config.maintenance,
    maintenanceMessage: config.maintenanceMessage,
    maintenanceReopensAt: config.maintenanceReopensAt,
    uploadMb: config.uploadMb,
    features: config.features,
  })
})
