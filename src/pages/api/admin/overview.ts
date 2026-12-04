import { campusRoute } from '../../../lib/campus-api'
import { supabaseAdmin } from '../../../lib/supabase'
import { pushChannel } from '../../../lib/push-notifications'
import { loadAcademicCatalogue } from '../../../lib/academics-server'

async function safeQuery<T>(fn: () => PromiseLike<{ data: T | null; count?: number | null; error: unknown }>, fallback: T) {
  try {
    const r = await fn()
    if (r.error) return { data: fallback, count: 0, missing: true }
    return { data: r.data ?? fallback, count: r.count ?? 0, missing: false }
  } catch {
    return { data: fallback, count: 0, missing: true }
  }
}

export default campusRoute(
  ['GET'],
  async (req, res) => {
    const sb = supabaseAdmin()
    const daysParam = String(req.query.days || '30')
    const days = daysParam === '7' ? 7 : daysParam === '90' ? 90 : daysParam === 'all' ? 0 : 30
    const now = Date.now()
    const rangeStartIso = days > 0 ? new Date(now - days * 86400_000).toISOString() : null
    const dayAgoIso = new Date(now - 86400_000).toISOString()
    const weekAgoIso = new Date(now - 7 * 86400_000).toISOString()
    const monthAgoIso = new Date(now - 30 * 86400_000).toISOString()
    const channel = pushChannel()

    // Fast badge-only mode for AdminShell sidebar
    if (req.query.badges === '1') {
      const [unreadReq, pendingMod, openRep] = await Promise.all([
        safeQuery(
          () => sb.from('campus_requests').select('id', { count: 'exact', head: true }).eq('admin_unread', true).neq('status', 'archived'),
          null
        ),
        safeQuery(
          () => sb.from('campus_posts').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          null
        ),
        safeQuery(
          () => sb.from('campus_reports').select('id', { count: 'exact', head: true }).eq('reviewed', false),
          null
        ),
      ])
      return res.json({
        unreadRequests: unreadReq.count,
        pendingModeration: pendingMod.count,
        openReports: openRep.count,
      })
    }

    const [
      { catalogue },
      coursesRes,
      agendaRes,
      profilesRes,
      subsRes,
      requestsRes,
      postsRes,
      reportsRes,
      pollsRes,
      votesRes,
      campaignsRes,
      adSummaryRes,
      deliveryStatsRes,
    ] = await Promise.all([
      loadAcademicCatalogue(),
      safeQuery(() => sb.from('courses').select('*').order('created_at', { ascending: false }).limit(1000), [] as any[]),
      safeQuery(() => sb.from('agenda_items').select('*').order('created_at', { ascending: false }).limit(500), [] as any[]),
      safeQuery(() => sb.from('campus_profiles').select('id,college_id,department_id,level,created_at,updated_at,last_active_at,pwa_installed').limit(5000), [] as any[]),
      safeQuery(() => sb.from('campus_push_subscriptions').select('id,device_id').eq('channel', channel).limit(5000), [] as any[]),
      safeQuery(() => sb.from('campus_requests').select('id,category,status,admin_unread,created_at').limit(2000), [] as any[]),
      safeQuery(() => sb.from('campus_posts').select('id,status,created_at').limit(2000), [] as any[]),
      safeQuery(() => sb.from('campus_reports').select('id', { count: 'exact', head: true }).eq('reviewed', false), null),
      safeQuery(() => sb.from('campus_polls').select('id,draft,closed,archived,opens,closes').limit(500), [] as any[]),
      safeQuery(() => sb.from('campus_votes').select('poll_id', { count: 'exact', head: true }), null),
      safeQuery(() => sb.from('campus_campaigns').select('id,title,enabled,paused,archived,starts_at,ends_at').limit(200), [] as any[]),
      safeQuery(() => sb.rpc('campus_ad_summary'), null as any),
      safeQuery(() => sb.rpc('campus_delivery_stats', { p_channel: channel }), [] as any[]),
    ])

    const collegeMap = new Map(catalogue.colleges.map(c => [c.id, c.code || c.name]))
    const deptMap = new Map(catalogue.departments.map(d => [d.id, d.name]))

    // 1. Student Analytics (strictly anonymous profiles & devices)
    const profiles = profilesRes.data
    let dau = 0
    let wau = 0
    let mau = 0
    let newProfiles = 0
    let returningProfiles = 0
    let pwaInstalls = 0
    const byCollege: Record<string, number> = {}
    const byDepartment: Record<string, number> = {}
    const byLevel: Record<string, number> = {}

    for (const p of profiles) {
      const lastAct = p.last_active_at || p.updated_at || p.created_at
      if (lastAct >= dayAgoIso) dau++
      if (lastAct >= weekAgoIso) wau++
      if (lastAct >= monthAgoIso) mau++
      if (p.pwa_installed) pwaInstalls++
      if (!rangeStartIso || p.created_at >= rangeStartIso) newProfiles++
      if (p.updated_at && p.created_at && Date.parse(p.updated_at) - Date.parse(p.created_at) > 60_000) returningProfiles++
      const cName = p.college_id ? collegeMap.get(p.college_id) || p.college_id : 'Unspecified'
      const dName = p.department_id ? deptMap.get(p.department_id) || p.department_id : 'Unspecified'
      const lv = p.level ? `${p.level}L` : 'Unspecified'
      byCollege[cName] = (byCollege[cName] || 0) + 1
      byDepartment[dName] = (byDepartment[dName] || 0) + 1
      byLevel[lv] = (byLevel[lv] || 0) + 1
    }

    // 2. Academic Resource Analytics
    const courses = coursesRes.data
    const totalDownloads = courses.reduce((s, c) => s + Number(c.download_count || 0), 0)
    const courseStorageBytes = courses.reduce((s, c) => s + Number(c.file_size || 0), 0)
    const topMaterials = [...courses]
      .sort((a, b) => Number(b.download_count || 0) - Number(a.download_count || 0))
      .slice(0, 8)
      .map(c => ({ id: c.id, title: c.title, course_code: c.course_code, downloads: c.download_count || 0 }))
    const recentUploads = courses.slice(0, 6).map(c => ({
      id: c.id,
      title: c.title,
      course_code: c.course_code,
      created_at: c.created_at,
    }))

    const reqRows = requestsRes.data
    const reqCatCounts: Record<string, number> = {}
    let unreadRequests = 0
    let pendingRequests = 0
    for (const r of reqRows) {
      if (r.admin_unread && r.status !== 'archived') unreadRequests++
      if (r.status === 'pending' || r.status === 'in progress') pendingRequests++
      reqCatCounts[r.category] = (reqCatCounts[r.category] || 0) + 1
    }

    // 3. Communication Analytics
    const agendas = agendaRes.data
    const nowIso = new Date(now).toISOString()
    const publishedAgendas = agendas.filter(
      a => (!a.publication_state || a.publication_state === 'published') && (!a.publish_at || a.publish_at <= nowIso)
    ).length
    const scheduledAgendas = agendas.filter(
      a => a.publication_state === 'published' && a.publish_at && a.publish_at > nowIso
    ).length

    const deliveryStats = deliveryStatsRes.data as Array<any>
    const notifTotals = deliveryStats.reduce(
      (acc: { attempts: number; accepted: number; failed: number; reads: number }, r: any) => {
        acc.attempts += Number(r.attempts || 0)
        acc.accepted += Number(r.accepted || 0)
        acc.failed += Number(r.failed || 0)
        acc.reads += Number(r.read_count || 0)
        return acc
      },
      { attempts: 0, accepted: 0, failed: 0, reads: 0 }
    )

    const posts = postsRes.data
    const activeDiscussions = posts.filter(p => p.status === 'published').length
    const pendingModeration = posts.filter(p => p.status === 'pending').length

    const polls = pollsRes.data
    const activePolls = polls.filter(
      p => !p.draft && !p.closed && !p.archived && Date.parse(p.opens) <= now && (!p.closes || Date.parse(p.closes) > now)
    ).length

    // 4. Advertisement Analytics
    const campaigns = campaignsRes.data
    const activeCampaigns = campaigns.filter(
      c =>
        c.enabled &&
        !c.paused &&
        !c.archived &&
        (!c.starts_at || Date.parse(c.starts_at) <= now) &&
        (!c.ends_at || Date.parse(c.ends_at) > now)
    ).length

    const adSummary = adSummaryRes.data
    const adCampaignRows = Array.isArray(adSummary?.campaigns) ? adSummary.campaigns : []
    const adTotals = adCampaignRows.reduce(
      (acc: any, row: any) => {
        acc.impressions += Number(row.impressions || 0)
        acc.taskCompletions += Number(row.task_completions || 0)
        acc.activeGrants += Number(row.active_grants || 0)
        acc.expiredGrants += Number(row.expired_grants || 0)
        return acc
      },
      { impressions: 0, taskCompletions: 0, activeGrants: 0, expiredGrants: 0 }
    )

    return res.json({
      days,
      generatedAt: new Date(now).toISOString(),
      migrationsPending: profilesRes.missing || requestsRes.missing,
      student: {
        totalProfiles: profiles.length,
        totalDevices: new Set([...profiles.map(p => p.id), ...subsRes.data.map(s => s.device_id)]).size,
        dau,
        wau,
        mau,
        newProfiles,
        returningProfiles,
        pwaInstalls,
        activePushSubscriptions: subsRes.data.length,
        byCollege: Object.entries(byCollege).sort((a, b) => b[1] - a[1]).slice(0, 8),
        byDepartment: Object.entries(byDepartment).sort((a, b) => b[1] - a[1]).slice(0, 10),
        byLevel: Object.entries(byLevel).sort((a, b) => a[0].localeCompare(b[0])),
      },
      resources: {
        totalMaterials: courses.length,
        totalDownloads,
        courseStorageBytes,
        topMaterials,
        recentUploads,
        frequentRequests: Object.entries(reqCatCounts).sort((a, b) => b[1] - a[1]).slice(0, 6),
      },
      communication: {
        publishedAgendas,
        scheduledAgendas,
        notificationAttempts: notifTotals.attempts,
        notificationAccepted: notifTotals.accepted,
        notificationFailed: notifTotals.failed,
        notificationReads: notifTotals.reads,
        unreadRequests,
        pendingRequests,
        activeDiscussions,
        pendingModeration,
        openReports: reportsRes.count,
        activePolls,
        totalPollVotes: votesRes.count,
      },
      advertisements: {
        activeCampaigns,
        totalCampaigns: campaigns.length,
        ...adTotals,
        campaigns: adCampaignRows.slice(0, 10),
      },
    })
  },
  true
)
