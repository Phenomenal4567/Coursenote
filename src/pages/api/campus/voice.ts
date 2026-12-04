import {
  audience,
  campusRoute,
  database,
  expectValue,
  field,
  matches,
  profileFor,
  settings,
} from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import {
  VOICE_REACTIONS,
  anonymousAuthorLabel,
  isVoiceScheduleOpen,
  sanitizeAndValidateContent,
  type VoiceSchedule,
} from '../../../lib/campus-content'
import { verifyAdminToken } from '../../../lib/auth'
import { supabaseAdmin } from '../../../lib/supabase'
import { dispatchAfterSave, logAdminAudit, pushChannel } from '../../../lib/push-notifications'

const MISSING_CODES = new Set(['PGRST202', 'PGRST205', '42883', '42P01'])

function isMissingSchema(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  if (err.code && MISSING_CODES.has(err.code)) return true
  const msg = (err.message || '').toLowerCase()
  return msg.includes('does not exist') || msg.includes('could not find')
}

const DEFAULT_VOICE_CONFIG = {
  voice: true,
  discussions: true,
  polls: true,
  posting: true,
  comments: true,
  reactions: true,
  moderate: true,
  maintenance: false,
  hourly_limit: 12,
  max_message_length: 1800,
  voice_opens: null as string | null,
  voice_closes: null as string | null,
  voice_schedule: {} as VoiceSchedule,
}

export default campusRoute(['GET', 'POST'], async (req, res) => {
  const device = campusDevice(req, res)
  const sb = supabaseAdmin()
  const staff = req.query.admin === '1'
  if (staff) {
    expectValue(verifyAdminToken(req.cookies.admin_token || ''), 'Admin sign-in required.', 401)
  }

  let config = { ...DEFAULT_VOICE_CONFIG }
  let migrationPending = false
  try {
    const loaded = await settings()
    if (loaded) {
      config = {
        ...DEFAULT_VOICE_CONFIG,
        ...loaded,
        reactions: loaded.reactions !== false,
        max_message_length: Number(loaded.max_message_length || 1800),
        voice_schedule: (loaded.voice_schedule || {}) as VoiceSchedule,
      }
    }
  } catch {
    migrationPending = true
  }

  const profile = await profileFor(device).catch(() => null)
  const scheduleOpen = isVoiceScheduleOpen(config.voice_schedule, config.voice_opens, config.voice_closes)
  const enabled = Boolean(config.voice && !config.maintenance && scheduleOpen)
  const flags = {
    enabled,
    scheduleOpen,
    discussions: enabled && Boolean(config.discussions),
    polls: enabled && Boolean(config.polls),
    posting: enabled && Boolean(config.discussions) && Boolean(config.posting),
    comments: enabled && Boolean(config.discussions) && Boolean(config.comments),
    reactions: enabled && Boolean(config.discussions) && Boolean(config.reactions),
    moderate: Boolean(config.moderate),
    maxMessageLength: config.max_message_length,
  }

  if (req.method === 'GET') {
    if (migrationPending) {
      return res.json({
        flags,
        config: staff ? config : undefined,
        posts: [],
        polls: [],
        reports: [],
        analytics: null,
        migrationPending: true,
      })
    }

    const page = Math.max(0, parseInt(String(req.query.page), 10) || 0)
    const nowIso = new Date().toISOString()

    let pq = sb
      .from('campus_posts')
      .select('id,device,body,status,pinned,closed,created_at,parent_id,audience')
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })

    let pollQuery = sb.from('campus_polls').select('*').order('created_at', { ascending: false })

    let parentPost: { id: string; device: string; audience: Record<string, string> } | null = null

    if (!staff) {
      pq = pq.eq('status', 'published').containedBy('audience', profile || {})
      const includeArchivedPolls = req.query.archived === '1'
      if (!includeArchivedPolls) pollQuery = pollQuery.eq('archived', false)
      pollQuery = pollQuery.eq('draft', false).lte('opens', nowIso).containedBy('audience', profile || {})

      if (typeof req.query.parent === 'string' && req.query.parent) {
        expectValue(/^[0-9a-f-]{36}$/i.test(req.query.parent), 'Invalid discussion ID.')
        const pRes = await sb
          .from('campus_posts')
          .select('id,device,audience,status,parent_id')
          .eq('id', req.query.parent)
          .maybeSingle()
        const parent = database(pRes)
        expectValue(
          parent && !parent.parent_id && parent.status === 'published' && matches(parent.audience, profile),
          'Discussion unavailable.',
          404
        )
        parentPost = parent
        pq = pq.eq('parent_id', parent.id)
      } else {
        pq = pq.is('parent_id', null)
      }
    } else if (typeof req.query.status === 'string' && req.query.status) {
      pq = pq.eq('status', req.query.status)
    }

    const [postsRes, pollsRes, reportsRes] = await Promise.all([
      staff || flags.discussions ? pq.range(page * 30, page * 30 + 29) : Promise.resolve({ data: [], error: null }),
      staff || flags.polls ? pollQuery.range(page * 30, page * 30 + 29) : Promise.resolve({ data: [], error: null }),
      staff
        ? sb.from('campus_reports').select('id,reason,post_id,reviewed,created_at').eq('reviewed', false).order('created_at', { ascending: false }).limit(50)
        : Promise.resolve({ data: [], error: null }),
    ])

    if (isMissingSchema(postsRes.error) || isMissingSchema(pollsRes.error)) {
      return res.json({
        flags,
        config: staff ? config : undefined,
        posts: [],
        polls: [],
        reports: [],
        analytics: null,
        migrationPending: true,
      })
    }

    const rawPosts = (database(postsRes) || []) as Array<any>
    const ballots = (database(pollsRes) || []) as Array<any>
    const reports = (database(reportsRes) || []) as Array<any>

    // Fetch reactions & reply counts for visible posts
    const postIds = rawPosts.map(p => p.id)
    const reactionsByPost = new Map<string, { counts: Record<string, number>; mine: string[] }>()
    const replyCountByPost = new Map<string, number>()

    if (postIds.length > 0) {
      const [rxRes, repRes] = await Promise.all([
        sb.from('campus_reactions').select('post_id,device,emoji').in('post_id', postIds),
        !req.query.parent
          ? sb.from('campus_posts').select('parent_id').in('parent_id', postIds).eq('status', 'published')
          : Promise.resolve({ data: [], error: null }),
      ])
      if (!rxRes.error && rxRes.data) {
        for (const r of rxRes.data as Array<{ post_id: string; device: string; emoji: string }>) {
          const entry = reactionsByPost.get(r.post_id) || { counts: {}, mine: [] }
          entry.counts[r.emoji] = (entry.counts[r.emoji] || 0) + 1
          if (r.device === device) entry.mine.push(r.emoji)
          reactionsByPost.set(r.post_id, entry)
        }
      }
      if (!repRes.error && repRes.data) {
        for (const r of repRes.data as Array<{ parent_id: string }>) {
          replyCountByPost.set(r.parent_id, (replyCountByPost.get(r.parent_id) || 0) + 1)
        }
      }
    }

    // Never expose raw `device` hash publicly!
    const posts = rawPosts.map(p => {
      const threadScope = parentPost?.id || p.parent_id || p.id
      const opDevice = parentPost?.device || (p.parent_id ? null : p.device)
      const rx = reactionsByPost.get(p.id) || { counts: {}, mine: [] }
      return {
        id: p.id,
        body: p.body,
        status: p.status,
        pinned: p.pinned,
        closed: p.closed,
        created_at: p.created_at,
        parent_id: p.parent_id,
        audience: p.audience || {},
        authorLabel: anonymousAuthorLabel(threadScope, p.device, opDevice),
        reactions: rx.counts,
        myReactions: rx.mine,
        replyCount: replyCountByPost.get(p.id) || 0,
      }
    })

    // Poll totals & user's own votes
    const pollIds = ballots.map(b => b.id)
    const visibleTotalIds = ballots.filter(b => staff || b.results).map(b => b.id)
    const [totalsRes, votesRes] = await Promise.all([
      visibleTotalIds.length ? sb.rpc('campus_poll_totals', { p_ids: visibleTotalIds }) : Promise.resolve({ data: [], error: null }),
      pollIds.length ? sb.from('campus_votes').select('poll_id,choices').eq('device', device).in('poll_id', pollIds) : Promise.resolve({ data: [], error: null }),
    ])
    const totals = (!totalsRes.error && totalsRes.data ? totalsRes.data : []) as Array<{
      poll_id: string
      option_index: number
      votes: number
    }>
    const votes = (!votesRes.error && votesRes.data ? votesRes.data : []) as Array<{
      poll_id: string
      choices: number[]
    }>

    const polls = ballots.map(p => {
      const optionTotals =
        staff || p.results
          ? (p.options as string[]).map((_: string, i: number) =>
              Number(totals.find(t => t.poll_id === p.id && t.option_index === i)?.votes || 0)
            )
          : null
      const totalVotes = optionTotals ? optionTotals.reduce((a, b) => a + b, 0) : null
      return {
        ...p,
        choices: votes.find(v => v.poll_id === p.id)?.choices || [],
        totals: optionTotals,
        totalVotes,
      }
    })

    let analytics: Record<string, unknown> | null = null
    if (staff) {
      const [allPostsRes, allPollsRes, allVotesRes, openRepRes] = await Promise.all([
        sb.from('campus_posts').select('status,audience').limit(2000),
        sb.from('campus_polls').select('id,draft,closed,archived,opens,closes').limit(500),
        sb.from('campus_votes').select('poll_id', { count: 'exact', head: true }),
        sb.from('campus_reports').select('id', { count: 'exact', head: true }).eq('reviewed', false),
      ])
      const allPosts = allPostsRes.data || []
      const allPolls = allPollsRes.data || []
      const groupCounts: Record<string, number> = {}
      let pendingModeration = 0
      let publishedPosts = 0
      for (const p of allPosts) {
        if (p.status === 'pending') pendingModeration++
        if (p.status === 'published') publishedPosts++
        const label = (p.audience as Record<string, string>)?.department_id || (p.audience as Record<string, string>)?.college_id || 'university-wide'
        groupCounts[label] = (groupCounts[label] || 0) + 1
      }
      const nowMs = Date.now()
      const activePolls = allPolls.filter(
        p =>
          !p.draft &&
          !p.closed &&
          !p.archived &&
          Date.parse(p.opens) <= nowMs &&
          (!p.closes || Date.parse(p.closes) > nowMs)
      ).length

      analytics = {
        totalPosts: allPosts.length,
        publishedPosts,
        pendingModeration,
        reportedMessages: openRepRes.count || 0,
        activePolls,
        totalPolls: allPolls.length,
        totalVotes: allVotesRes.count || 0,
        byGroup: Object.entries(groupCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([group, postsCount]) => ({ group, postsCount })),
      }
    }

    return res.json({
      flags,
      config: staff ? config : undefined,
      posts,
      polls,
      reports,
      analytics,
      migrationPending: false,
    })
  }

  // ─── POST ACTIONS ────────────────────────────────────────────────────────────
  const { action, id } = req.body || {}

  if (staff) {
    if (action === 'settings') {
      const booleans = ['voice', 'discussions', 'polls', 'posting', 'comments', 'reactions', 'moderate']
      const change: Record<string, unknown> = {}
      for (const key of booleans) {
        if (typeof req.body[key] === 'boolean') change[key] = req.body[key]
      }
      if ('hourly_limit' in req.body) {
        const n = Number(req.body.hourly_limit)
        expectValue(Number.isInteger(n) && n >= 1 && n <= 100, 'Hourly limit must be between 1 and 100.')
        change.hourly_limit = n
      }
      if ('max_message_length' in req.body) {
        const n = Number(req.body.max_message_length)
        expectValue(Number.isInteger(n) && n >= 100 && n <= 5000, 'Message length limit must be 100–5000 characters.')
        change.max_message_length = n
      }
      if ('voice_opens' in req.body) change.voice_opens = req.body.voice_opens || null
      if ('voice_closes' in req.body) change.voice_closes = req.body.voice_closes || null
      if ('voice_schedule' in req.body && req.body.voice_schedule && typeof req.body.voice_schedule === 'object') {
        const sc = req.body.voice_schedule as VoiceSchedule
        const days = Array.isArray(sc.days)
          ? sc.days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
          : []
        change.voice_schedule = {
          enabled: sc.enabled === true,
          days,
          startTime: typeof sc.startTime === 'string' && /^\d{2}:\d{2}$/.test(sc.startTime) ? sc.startTime : '18:00',
          endTime: typeof sc.endTime === 'string' && /^\d{2}:\d{2}$/.test(sc.endTime) ? sc.endTime : '23:59',
        }
      }
      database(await sb.from('campus_settings').update(change).eq('id', 1))
      void logAdminAudit('voice.settings', '1', change)
      return res.json({ ok: true })
    }

    if (action === 'poll' || action === 'editPoll') {
      const options = req.body.options
      expectValue(Array.isArray(options) && options.length >= 2 && options.length <= 10, 'Enter 2 to 10 choices.')
      const clean = options.map((o: unknown) => field(o, 120, 'option'))
      expectValue(new Set(clean).size === clean.length, 'Use distinct choices.')
      const question = field(req.body.question, 240, 'question')
      const description = typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 1000) : ''
      const aud = audience(req.body.audience || {})
      const opens = req.body.opens || new Date().toISOString()
      const closes = req.body.closes || null
      const draft = req.body.draft === true

      if (action === 'editPoll') {
        expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid poll ID.')
        const existing = database(await sb.from('campus_polls').select('*').eq('id', id).single())
        const { count: voteCount } = await sb
          .from('campus_votes')
          .select('poll_id', { count: 'exact', head: true })
          .eq('poll_id', id)
        const optionsChanged = JSON.stringify(existing.options) !== JSON.stringify(clean)
        if ((voteCount || 0) > 0 && optionsChanged) {
          expectValue(
            false,
            'Answer options cannot be modified after voting has started. Duplicate the poll instead.',
            409
          )
        }
        database(
          await sb
            .from('campus_polls')
            .update({
              question,
              description,
              options: clean,
              multiple: req.body.multiple === true,
              results: req.body.results !== false,
              draft,
              audience: aud,
              opens,
              closes,
            })
            .eq('id', id)
        )
      } else {
        const inserted = database(
          await sb
            .from('campus_polls')
            .insert({
              question,
              description,
              options: clean,
              multiple: req.body.multiple === true,
              results: req.body.results !== false,
              draft,
              audience: aud,
              opens,
              closes,
            })
            .select()
            .single()
        )
        if (!draft && req.body.notifyStudents === true && inserted?.id) {
          await sb.from('campus_notices').upsert(
            {
              event_key: `poll:${inserted.id}`,
              channel: pushChannel(),
              kind: 'Student engagement',
              priority: 'normal',
              title: `New Campus Poll: ${question.slice(0, 120)}`,
              body: description || 'Cast your anonymous vote now in Student Voice.',
              path: '/voice?tab=polls',
              audiences: Object.keys(aud).length ? [aud] : [],
              publish_at: opens,
              expires_at: closes,
            },
            { onConflict: 'event_key', ignoreDuplicates: true }
          )
          await dispatchAfterSave()
        }
      }
      void logAdminAudit(`voice.${action}`, id || null)
      return res.json({ ok: true })
    }

    if (action === 'duplicatePoll') {
      expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid poll ID.')
      const orig = database(await sb.from('campus_polls').select('*').eq('id', id).single())
      database(
        await sb.from('campus_polls').insert({
          question: `${orig.question} (Copy)`.slice(0, 240),
          description: orig.description || '',
          options: orig.options,
          multiple: orig.multiple,
          results: orig.results,
          draft: true,
          closed: false,
          archived: false,
          audience: orig.audience || {},
          opens: new Date().toISOString(),
          closes: null,
        })
      )
      void logAdminAudit('voice.duplicatePoll', id)
      return res.json({ ok: true })
    }

    if (
      action === 'publishPoll' ||
      action === 'closePoll' ||
      action === 'reopenPoll' ||
      action === 'archivePoll' ||
      action === 'toggleResults'
    ) {
      expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid poll ID.')
      const patch =
        action === 'publishPoll'
          ? { draft: false, archived: false }
          : action === 'closePoll'
          ? { closed: true }
          : action === 'reopenPoll'
          ? { closed: false }
          : action === 'archivePoll'
          ? { archived: true, closed: true }
          : { results: req.body.results === true }
      database(await sb.from('campus_polls').update(patch).eq('id', id))
      void logAdminAudit(`voice.${action}`, id)
      return res.json({ ok: true })
    }

    if (action === 'deletePoll') {
      expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid poll ID.')
      database(await sb.from('campus_polls').delete().eq('id', id))
      void logAdminAudit('voice.deletePoll', id)
      return res.json({ ok: true })
    }

    if (action === 'review') {
      expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid report ID.')
      database(await sb.from('campus_reports').update({ reviewed: true }).eq('id', id))
      void logAdminAudit('voice.reviewReport', id)
      return res.json({ ok: true })
    }

    // Post moderation actions
    expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid post ID.')
    const post = database(await sb.from('campus_posts').select('id,device').eq('id', id).maybeSingle())
    expectValue(post, 'Post unavailable.', 404)

    if (action === 'restrict') {
      database(await sb.from('campus_blocks').upsert({ device: post.device }))
    } else if (action === 'delete') {
      database(await sb.from('campus_posts').delete().eq('id', id))
    } else {
      const changes: Record<string, object> = {
        approve: { status: 'published' },
        reject: { status: 'rejected' },
        hide: { status: 'hidden' },
        archive: { status: 'archived' },
        pin: { pinned: true },
        unpin: { pinned: false },
        close: { closed: true },
        reopen: { closed: false },
      }
      expectValue(Object.hasOwn(changes, action), 'Unknown moderation action.')
      database(await sb.from('campus_posts').update(changes[action]).eq('id', id))
    }
    void logAdminAudit(`voice.${action}`, id)
    return res.json({ ok: true })
  }

  // ─── STUDENT ACTIONS ─────────────────────────────────────────────────────────
  expectValue(flags.enabled, 'Student Voice is currently closed.', 403)
  expectValue(
    !database(await sb.from('campus_blocks').select('device').eq('device', device).maybeSingle()),
    'Participation is restricted for this browser session.',
    403
  )
  expectValue(
    database(await sb.rpc('campus_allow', { p_device: device, p_action: 'voice', p_limit: config.hourly_limit })),
    'Hourly participation limit reached. Please try again shortly.',
    429
  )

  if (action === 'vote') {
    expectValue(flags.polls, 'Polls are currently disabled.', 403)
    expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid poll ID.')
    const r = await sb.rpc('campus_vote', { p_device: device, p_poll: id, p_choices: req.body.choices })
    expectValue(!r.error, 'Vote unavailable or already recorded for this poll.', 409)
    return res.json({ ok: true })
  }

  expectValue(flags.discussions, 'Anonymous discussions are currently disabled.', 403)

  if (action === 'react') {
    expectValue(flags.reactions, 'Reactions are currently disabled.', 403)
    expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid post ID.')
    const emoji = String(req.body?.emoji || '')
    expectValue((VOICE_REACTIONS as readonly string[]).includes(emoji), 'Unsupported reaction.')
    const targetPost = database(await sb.from('campus_posts').select('id,audience,status').eq('id', id).maybeSingle())
    expectValue(targetPost && targetPost.status === 'published' && matches(targetPost.audience, profile), 'Post unavailable.', 404)

    const existing = await sb
      .from('campus_reactions')
      .select('emoji')
      .eq('post_id', id)
      .eq('device', device)
      .eq('emoji', emoji)
      .maybeSingle()

    if (existing.data) {
      await sb.from('campus_reactions').delete().eq('post_id', id).eq('device', device).eq('emoji', emoji)
      return res.json({ ok: true, reacted: false })
    }
    await sb.from('campus_reactions').insert({ post_id: id, device, emoji })
    return res.json({ ok: true, reacted: true })
  }

  if (action === 'report') {
    expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid post ID.')
    const targetPost = database(await sb.from('campus_posts').select('id,audience,status').eq('id', id).maybeSingle())
    expectValue(targetPost && targetPost.status === 'published' && matches(targetPost.audience, profile), 'Post unavailable.', 404)
    database(
      await sb.from('campus_reports').upsert(
        { device, post_id: id, reason: field(req.body.reason, 500, 'reason') },
        { onConflict: 'device,post_id', ignoreDuplicates: true }
      )
    )
    return res.json({ ok: true })
  }

  expectValue(action === 'post', 'Unknown action.')

  let targetAudience: Record<string, string> = profile?.university_id
    ? { university_id: profile.university_id }
    : { university_id: 'lasustech' }

  if (id) {
    expectValue(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Invalid discussion ID.')
    const parent = database(await sb.from('campus_posts').select('*').eq('id', id).maybeSingle())
    expectValue(
      parent && matches(parent.audience, profile || { university_id: 'lasustech' }) && parent.status === 'published',
      'Discussion unavailable.',
      404
    )
    expectValue(flags.comments && !parent.parent_id && !parent.closed, 'Replies are closed for this discussion.', 403)
    targetAudience = parent.audience
  } else {
    expectValue(flags.posting && profile, 'Complete your academic setup to start a new anonymous discussion.', 403)
    const scope = String(req.body?.scope || 'university')
    const uniId = profile?.university_id || 'lasustech'
    if (scope === 'college' && profile?.college_id) {
      targetAudience = { university_id: uniId, college_id: profile.college_id }
    } else if (scope === 'department' && profile?.college_id && profile?.department_id) {
      targetAudience = {
        university_id: uniId,
        college_id: profile.college_id,
        department_id: profile.department_id,
      }
    } else if (scope === 'level' && profile?.college_id && profile?.department_id && profile?.level) {
      targetAudience = {
        university_id: uniId,
        college_id: profile.college_id,
        department_id: profile.department_id,
        level: profile.level,
      }
    }
  }

  const checked = sanitizeAndValidateContent(req.body?.body, config.max_message_length)
  expectValue(checked.ok, checked.ok ? '' : checked.error)
  if (!checked.ok) return

  // Duplicate submission detection (same normalized text from same device within 15 minutes)
  const dupCutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString()
  const dupRes = await sb
    .from('campus_posts')
    .select('id')
    .eq('device', device)
    .eq('body_hash', checked.hash)
    .gte('created_at', dupCutoff)
    .limit(1)
  expectValue(!dupRes.data?.length, 'Duplicate message detected. Please wait before posting the same message again.', 409)

  database(
    await sb.from('campus_posts').insert({
      device,
      audience: targetAudience,
      parent_id: id || null,
      body: checked.text,
      body_hash: checked.hash,
      status: config.moderate ? 'pending' : 'published',
    })
  )

  return res.status(201).json({
    ok: true,
    pendingApproval: Boolean(config.moderate),
  })
})
