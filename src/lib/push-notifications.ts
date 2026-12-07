import { sendNotification } from 'web-push'
import { supabaseAdmin } from './supabase'
import { database, expectValue } from './campus-api'
import { signPushReceipt } from './push-receipts'

export function pushChannel() {
  return (
    process.env.CAMPUS_PUSH_CHANNEL ||
    (process.env.VERCEL_ENV === 'preview'
      ? 'preview-' + process.env.VERCEL_URL
      : process.env.NODE_ENV === 'production'
      ? 'production'
      : 'development')
  )
}

function resolveVapidSubject(): string {
  const raw = (process.env.VAPID_SUBJECT || '').trim()
  if (/^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s/$.?#].[^\s]*)$/i.test(raw)) {
    return raw
  }
  try {
    const site = new URL(process.env.NEXT_PUBLIC_SITE_URL || '')
    if (site.protocol === 'https:' && !site.username && !site.password) {
      return site.origin
    }
  } catch {
    /* Fall back to canonical Melnest mailto contact for localhost/dev environments. */
  }
  return 'mailto:campus@melnest.com.ng'
}

export function vapidDetails() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim()
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim()
  const subject = resolveVapidSubject()
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null
}

export function pushEndpoint(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return false
  try {
    const u = new URL(value)
    // Only browser push services may receive outbound delivery requests.
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.hash &&
      [
        'fcm.googleapis.com',
        'updates.push.services.mozilla.com',
        'push.apple.com',
        'notify.windows.com',
      ].some(host => u.hostname === host || u.hostname.endsWith('.' + host))
    )
  } catch {
    return false
  }
}

export function localDestination(value: unknown, fallback = '/notifications') {
  if (value === undefined || value === '' || value === null) return fallback
  expectValue(
    typeof value === 'string' &&
      /^\/(?!\/)/.test(value) &&
      !/[\\\x00-\x20]/.test(value) &&
      value.length <= 1024,
    'Choose an application path starting with /.'
  )
  const path = new URL(value, 'https://local.invalid')
  expectValue(
    path.origin === 'https://local.invalid' && !path.pathname.startsWith('//') && !/^\/(admin|api)(\/|$)/.test(path.pathname),
    'Choose a student-facing destination.'
  )
  expectValue((path.pathname + path.search + path.hash).length <= 1024, 'Destination is too long.')
  return path.pathname + path.search + path.hash
}

function declarativeOrigin() {
  try {
    const site = new URL(process.env.NEXT_PUBLIC_SITE_URL || '')
    if (site.protocol === 'https:' && !site.username && !site.password && process.env.VERCEL_ENV !== 'preview') return site.origin
  } catch { /* A canonical origin is optional for classic push. */ }
  return null
}

type Delivery = {
  notice_id: string
  subscription_id: string
  attempts: number
  kind: string
  image?: string
  deadline: string
  endpoint: string
  keys: { auth: string; p256dh: string }
  title: string
  body: string
  path: string
  icon: string | null
  priority?: 'low' | 'normal' | 'important' | 'urgent'
}

async function deliver(d: Delivery, vapid: NonNullable<ReturnType<typeof vapidDetails>>) {
  let code = 0
  let status = 'accepted'
  let delay = 60 * 2 ** Math.min(d.attempts, 6)
  try {
    if (!pushEndpoint(d.endpoint)) throw { statusCode: 400 }
    const ttl = Math.floor((Date.parse(d.deadline) - Date.now()) / 1000)
    if (!Number.isFinite(ttl) || ttl <= 0) throw { statusCode: 422 }
    const path = localDestination(d.path)
    const privateRequest = d.kind === 'Help & Requests'
    const title = privateRequest ? 'MELNEST Campus request update' : d.title.slice(0, 160)
    const body = privateRequest ? 'Open your requests to view the update.' : d.body.slice(0, 380)
    const icon = d.icon === '/branding/campus/icon-512.png' ? d.icon : '/branding/campus/icon-192.png'
    const image = d.image === '/branding/campus/social.png' ? d.image : undefined
    const origin = declarativeOrigin()
    // Older installed workers still read the top-level fields during a rolling update.
    const receipt = { subscription: d.subscription_id, signature: signPushReceipt(d.notice_id, d.subscription_id, vapid.privateKey) }
    const classic = { title, body, icon, image, path, id: d.notice_id, category: d.kind, priority: d.priority, receipt }
    const declarative = origin ? JSON.stringify({
      ...classic, web_push: 8030,
      notification: { title, body, icon, image, tag: d.notice_id, navigate: new URL(path, origin).href,
        data: { id: d.notice_id, path, category: d.kind, receipt } },
    }) : null
    const payload = declarative && Buffer.byteLength(declarative) <= 3900 ? declarative : JSON.stringify(classic)
    const result = await sendNotification(
      { endpoint: d.endpoint, keys: d.keys },
      payload,
      {
        vapidDetails: vapid,
        TTL: ttl,
        topic: d.notice_id.replace(/-/g, '').slice(0, 32),
        timeout: 8000,
        urgency: d.priority === 'low' ? 'low' : d.priority === 'important' || d.priority === 'urgent' ? 'high' : 'normal',
      }
    )
    code = result.statusCode
  } catch (error) {
    const failure = error as { statusCode?: number; headers?: Record<string, string> }
    code = failure.statusCode || 0
    const retry = !code || code === 408 || code === 429 || code >= 500
    status = retry && d.attempts < 5 ? 'retry' : 'failed'
    const header = failure.headers?.['retry-after'] || ''
    const after = /^\d+$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000
    if (Number.isFinite(after) && after > 0) delay = Math.max(delay, Math.min(after, Math.max(0, (Date.parse(d.deadline) - Date.now()) / 1000)))
  }
  database(
    await supabaseAdmin().rpc('campus_finish_push_v2', {
      p_endpoint: d.endpoint,
      p_notice: d.notice_id,
      p_sub: d.subscription_id,
      p_attempt: d.attempts,
      p_code: code,
      p_state: status,
      p_retry: new Date(Date.now() + delay * 1000).toISOString(),
    })
  )
  return status
}

export async function dispatchPush() {
  const vapid = vapidDetails()
  if (!vapid) return { configured: false, attempted: 0 }
  const rows = database(
    await supabaseAdmin().rpc('campus_claim_push_v2', { p_channel: pushChannel(), p_limit: 16 })
  ) as Delivery[]
  // Bound simultaneous provider requests and work per serverless invocation.
  for (let i = 0; i < rows.length; i += 8) {
    await Promise.all(rows.slice(i, i + 8).map(d => deliver(d, vapid)))
  }
  return { configured: true, attempted: rows.length }
}

export async function dispatchAfterSave() {
  // The durable queue survives timeouts or temporary database/provider failures.
  try {
    return await dispatchPush()
  } catch {
    return { configured: Boolean(vapidDetails()), attempted: 0, queued: true }
  }
}

export async function queueDeviceTest(device: string) {
  expectValue(vapidDetails(), 'Push delivery is not configured.', 503)
  const channel = pushChannel()
  const sb = supabaseAdmin()
  const current = database(await sb.from('campus_push_subscriptions').select('id')
    .eq('device_id', device).eq('channel', channel).maybeSingle())
  expectValue(current, 'Enable notifications on the selected device first.', 409)
  const result = await sb.from('campus_notices').insert({
    event_key: ['test', channel, device, Math.floor(Date.now() / 60000)].join(':'),
    channel, device_id: device, kind: 'Device test', title: 'MELNEST Campus test',
    body: 'Your device received a system push notification.', path: '/notifications',
  })
  expectValue(result.error?.code !== '23505', 'One test per device per minute. Try again later.', 429)
  database(result)
  await dispatchAfterSave()
}

export async function estimatePushAudience(
  audiences: Record<string, string>[],
  deviceId: string | null = null,
  priority = 'normal'
): Promise<number> {
  return Number(database(await supabaseAdmin().rpc('campus_estimate_push_v2', {
    p_channel: pushChannel(), p_audiences: audiences, p_device: deviceId, p_priority: priority,
  })))
}

export async function logAdminAudit(
  action: string,
  target: string | null,
  detail: Record<string, unknown> = {},
  actor = 'primary-admin'
) {
  try {
    const [entity, ...rest] = action.split('.')
    const operation = rest.join('.') || action
    await supabaseAdmin().from('campus_audit').insert({
      entity: entity || 'platform',
      operation,
      record_id: target,
      actor,
      detail,
    })
  } catch {
    /* Non-blocking audit write so pre-migration environments continue smoothly. */
  }
}

export async function notifyDevice(
  deviceId: string,
  title: string,
  body: string,
  path: string,
  eventKey: string
) {
  database(
    await supabaseAdmin().from('campus_notices').upsert(
      {
        event_key: eventKey,
        channel: pushChannel(),
        kind: 'Help & Requests',
        priority: 'normal',
        title,
        body,
        path: localDestination(path),
        device_id: deviceId,
      },
      { onConflict: 'event_key', ignoreDuplicates: true }
    )
  )
  await dispatchAfterSave()
}
