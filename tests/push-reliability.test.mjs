import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
import { createECDH, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import ts from 'typescript'
import { generateRequestDetails, generateVAPIDKeys } from 'web-push'
import ece from 'http_ece'

const workerScript = readFileSync('public/sw.js', 'utf8')
const senderScript = ts.transpile(readFileSync('src/lib/push-notifications.ts', 'utf8'), {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
})
const origin = 'https://campus.example.invalid'
const endpoint = 'https://web.push.apple.com/fixture'
const receiver = createECDH('prime256v1')
const keys = { p256dh: receiver.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') }
const vapid = generateVAPIDKeys()

function worker() {
  const listeners = {}, shown = [], windows = []
  const self = {
    addEventListener: (name, callback) => { listeners[name] = callback },
    location: { origin }, navigator: {},
    registration: { showNotification: async (title, options) => shown.push({ title, ...options }) },
    clients: { matchAll: async () => [], openWindow: async url => windows.push(url) },
  }
  runInNewContext(workerScript, { self, URL, fetch: async () => { throw new Error('offline') } })
  async function emit(name, event) {
    let work
    listeners[name]({ ...event, waitUntil: promise => { work = promise } })
    assert.ok(work)
    await work
  }
  return { emit, shown, windows }
}

async function dispatch({ failure, override, classic = false } = {}) {
  let finished, decrypted
  const delivery = { notice_id: 'abc', subscription_id: 'sub', attempts: 1, keys, endpoint,
    title: 'Lecture', body: 'Room 12', priority: 'important', kind: 'Lecture announcement',
    path: '/agenda?item=abc', deadline: new Date(Date.now() + 3600000).toISOString(), ...override }
  const modules = {
    './supabase': { supabaseAdmin: () => ({ rpc: async (name, args) => {
      if (name === 'campus_claim_push_v2') return { data: [delivery] }
      assert.equal(name, 'campus_finish_push_v2')
      finished = args
      return {}
    } }) },
    './campus-api': { database: result => result.data, expectValue: assert.ok },
    './push-receipts': { signPushReceipt: () => 'fixture-signature' },
    'web-push': { sendNotification: async (sub, payload, options) => {
      const req = generateRequestDetails(sub, payload, options)
      assert.equal(req.headers['Content-Encoding'], 'aes128gcm')
      assert.ok(req.headers.Authorization.startsWith('vapid '))
      assert.ok(options.TTL > 0 && options.TTL <= 3600)
      decrypted = JSON.parse(ece.decrypt(req.body, {
        version: 'aes128gcm', privateKey: receiver, authSecret: keys.auth,
      }))
      if (failure) throw failure
      return { statusCode: 201 }
    } },
  }
  const exports = {}
  runInNewContext(senderScript, { exports, require: key => modules[key], URL, Buffer, process: { env: {
    VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:test@example.invalid',
    NEXT_PUBLIC_SITE_URL: classic ? '' : origin,
  } } })
  await exports.dispatchPush()
  return { finished, decrypted }
}

for (const classic of [false, true]) {
  test('encrypted sender to offline worker with zero windows, classic=' + classic, async () => {
    const { finished, decrypted } = await dispatch({ classic })
    assert.equal(finished.p_state, 'accepted')
    const w = worker()
    await w.emit('push', { data: { json: () => decrypted } })
    assert.equal(w.shown.length, 1)
    assert.equal(w.shown[0].title, 'Lecture')
    assert.equal(w.shown[0].body, 'Room 12')
    await w.emit('notificationclick', { notification: { ...w.shown[0], close() {} } })
    assert.deepEqual(w.windows, [origin + '/agenda?item=abc'])
  })
}
test('malformed payload still displays and foreign click falls back to inbox', async () => {
  const w = worker()
  await w.emit('push', { data: { json() { throw Error('bad json') } } })
  assert.equal(w.shown[0].title, 'MELNEST Campus')
  await w.emit('notificationclick', { notification: { data: { path: '/a/..//elsewhere.invalid' }, close() {} } })
  assert.deepEqual(w.windows, [origin + '/notifications'])
})
test('private requests have generic previews', async () => {
  const { decrypted } = await dispatch({ override: { kind: 'Help & Requests', body: 'Private text' } })
  assert.ok(!JSON.stringify(decrypted).includes('Private text'))
})
for (const [code, status] of [[0,'retry'],[403,'failed'],[404,'failed'],[410,'failed'],[429,'retry'],[503,'retry']]) {
  test('provider response ' + code, async () => {
    const after = new Date(Date.now() + 600000).toUTCString()
    const { finished } = await dispatch({ failure: { statusCode: code, headers: { 'retry-after': after } } })
    assert.equal(finished.p_state, status)
    assert.equal(finished.p_code, code)
    if (code === 429) assert.ok(Date.parse(finished.p_retry) >= Date.parse(after))
  })
}

function subscriptionFixture({ intent = 'on', subscribed = true, expired = false } = {}) {
  const memory = new Map([['campus.push.intent', intent]])
  const writes = []
  let removed = 0
  let created = 0
  const subscription = {
    options: {}, expirationTime: expired ? Date.now() - 100 : null,
    unsubscribe: async () => { removed++; return true },
    toJSON: () => ({ endpoint: 'fixture' }),
  }
  const reg = { pushManager: { getSubscription: async () => subscription, subscribe: async () => { created++; return subscription } } }
  const exports = {}
  const config = { publicKey: vapid.publicKey, subscribed, preferences: { urgentOnly: true } }
  const api = { campusFetch: async (_, body) => { if (body) writes.push(body); return config } }
  const academics = { ACADEMIC_PREF_STORAGE_KEY: 'melnest.academic-preferences.v1' }
  runInNewContext(ts.transpile(readFileSync('src/lib/push-client.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  }), {
    exports, require: id => (id === './academics' ? academics : api), atob, navigator: {}, Notification: { permission: 'granted' },
    localStorage: { getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value) },
  })
  return { reg, exports, writes, memory, counts: () => [removed, created] }
}

test('explicit opt-out survives automatic reconciliation', async () => {
  const fixture = subscriptionFixture({ intent: 'off' })
  assert.equal(await fixture.exports.syncPush(fixture.reg), false)
  assert.equal(fixture.writes.length, 0)
})
test('expired subscription renews with the saved academic alert preference', async () => {
  const fixture = subscriptionFixture({ expired: true })
  assert.equal(await fixture.exports.syncPush(fixture.reg), true)
  assert.deepEqual(fixture.counts(), [1, 1])
  assert.equal(fixture.writes[0].preferences.urgentOnly, true)
  assert.ok(fixture.memory.get('campus.push.verified'))
})
test('a missing backend row replaces the stale local endpoint', async () => {
  const fixture = subscriptionFixture({ subscribed: false })
  await fixture.exports.syncPush(fixture.reg, true)
  assert.deepEqual(fixture.counts(), [1, 1])
  await fixture.exports.disablePush(fixture.reg)
  assert.equal(fixture.writes.at(-1).method, 'DELETE')
  assert.equal(fixture.memory.get('campus.push.intent'), 'off')
})

test('signed receipts are bound to both notice and subscription', () => {
  const exports = {}
  runInNewContext(ts.transpile(readFileSync('src/lib/push-receipts.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  }), { exports, require: () => crypto, Buffer })
  const notice = crypto.randomUUID(), subscription = crypto.randomUUID(), other = crypto.randomUUID()
  const signature = exports.signPushReceipt(notice, subscription, 'secret')
  assert.equal(exports.validPushReceipt(notice, subscription, signature, 'secret'), true)
  assert.equal(exports.validPushReceipt(notice, other, signature, 'secret'), false)
  assert.equal(exports.validPushReceipt(other, subscription, signature, 'secret'), false)
  assert.equal(exports.validPushReceipt(notice, subscription, signature, 'other-secret'), false)
  assert.equal(exports.validPushReceipt(notice, subscription, 'bad', 'secret'), false)
})

test('vapidDetails falls back to NEXT_PUBLIC_VAPID_PUBLIC_KEY and default RFC 8292 mailto subject', () => {
  const exports = {}
  runInNewContext(senderScript, {
    exports,
    require: () => ({}),
    URL,
    Buffer,
    process: {
      env: {
        NEXT_PUBLIC_VAPID_PUBLIC_KEY: vapid.publicKey,
        VAPID_PRIVATE_KEY: vapid.privateKey,
      },
    },
  })
  const details = exports.vapidDetails()
  assert.ok(details)
  assert.equal(details.publicKey, vapid.publicKey)
  assert.equal(details.subject, 'mailto:campus@melnest.com.ng')
})

test('academic preferences in localStorage are synced to push backend on subscription save', async () => {
  const fixture = subscriptionFixture({ subscribed: false })
  const savedProfile = {
    university_id: 'lasustech',
    college_id: 'lasustech-coet',
    department_id: 'lasustech-coet-computer-engineering',
    level: '200',
  }
  fixture.memory.set('melnest.academic-preferences.v1', JSON.stringify(savedProfile))
  await fixture.exports.syncPush(fixture.reg, true)
  assert.equal(JSON.stringify(fixture.writes[0].academicProfile), JSON.stringify(savedProfile))
})

test('service worker pushsubscriptionchange renews cleanly without Notification global in worker scope', async () => {
  const listeners = {}, posts = []
  const renewedSub = { toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/new', keys }) }
  const self = {
    addEventListener: (name, cb) => { listeners[name] = cb },
    location: { origin },
    navigator: {},
    registration: {
      pushManager: { subscribe: async () => renewedSub },
      showNotification: async () => {},
    },
    clients: { matchAll: async () => [], openWindow: async () => {} },
  }
  runInNewContext(workerScript, {
    self,
    URL,
    atob,
    Uint8Array,
    fetch: async (_url, init) => {
      if (!init) return { ok: true, json: async () => ({ publicKey: vapid.publicKey }) }
      posts.push(JSON.parse(init.body))
      return { ok: true, json: async () => ({ ok: true }) }
    },
  })
  let work
  listeners.pushsubscriptionchange({
    oldSubscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/old', options: {} },
    waitUntil: p => { work = p },
  })
  await work
  assert.equal(posts.length, 1)
  assert.equal(posts[0].previousEndpoint, 'https://fcm.googleapis.com/fcm/send/old')
  assert.equal(posts[0].endpoint, 'https://fcm.googleapis.com/fcm/send/new')
})

test('push-prompt-schedule shows initial alert setup, snoozes for 7 days, and wakes as 7-day reminder', () => {
  const scheduleScript = ts.transpile(readFileSync('src/lib/push-prompt-schedule.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  })
  const mod = { exports: {} }
  runInNewContext(scheduleScript, { exports: mod.exports, module: mod })
  const {
    SEVEN_DAYS_MS,
    readPushAlertSchedule,
    snoozePushAlertForSevenDays,
    markPushAlertActivated,
    evaluatePushPromptEligibility,
  } = mod.exports

  const mem = new Map()
  const storage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
  }

  const t0 = 1_700_000_000_000
  const initial = readPushAlertSchedule(storage, t0)
  const e0 = evaluatePushPromptEligibility(initial, false, t0)
  assert.equal(e0.due, true)
  assert.equal(e0.kind, 'initial-setup')

  // Snooze for 7 days
  const snoozed = snoozePushAlertForSevenDays(storage, t0)
  assert.equal(snoozed.dismissCount, 1)
  assert.equal(snoozed.remindAt, t0 + SEVEN_DAYS_MS)

  // Day 3: still snoozed
  const eDay3 = evaluatePushPromptEligibility(snoozed, false, t0 + 3 * 24 * 60 * 60 * 1000)
  assert.equal(eDay3.due, false)

  // Day 7: wakes up as a 7-day reminder!
  const eDay7 = evaluatePushPromptEligibility(snoozed, false, t0 + SEVEN_DAYS_MS + 1000)
  assert.equal(eDay7.due, true)
  assert.equal(eDay7.kind, 'seven-day-reminder')
  assert.ok(eDay7.daysSinceFirstPrompt >= 7)

  // Once user activates notifications, prompt stops while subscribed
  const activated = markPushAlertActivated(storage, t0 + SEVEN_DAYS_MS + 2000)
  const eSubscribed = evaluatePushPromptEligibility(activated, true, t0 + 14 * 24 * 60 * 60 * 1000)
  assert.equal(eSubscribed.due, false)
})

test('targeting matrix compiles multi-checked colleges, departments, and levels and collapses badge labels', () => {
  const targetingScript = ts.transpile(readFileSync('src/lib/targeting.ts', 'utf8'), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  })
  const mod = { exports: {} }
  runInNewContext(targetingScript, { exports: mod.exports, module: mod })
  const {
    buildAudiencesFromMatrix,
    parseMatrixFromAudiences,
    describeAudienceGroups,
    matchesAudiences,
  } = mod.exports

  const catalogue = {
    universities: [{ id: 'lasustech', name: 'LASUSTECH', short_name: 'LASUSTECH' }],
    colleges: [
      { id: 'lasustech-coet', name: 'Engineering', code: 'COET', university_id: 'lasustech' },
      { id: 'lasustech-cobas', name: 'Basic Sciences', code: 'COBAS', university_id: 'lasustech' },
    ],
    departments: [
      { id: 'lasustech-coet-eee', name: 'Electrical Engineering', college_id: 'lasustech-coet' },
      { id: 'lasustech-coet-cpe', name: 'Computer Engineering', college_id: 'lasustech-coet' },
    ],
    programmes: [],
  }

  // Multi-dept + multi-level (2 depts x 2 levels = 4 groups)
  const groups = buildAudiencesFromMatrix(
    {
      universityId: 'lasustech',
      collegeIds: ['lasustech-coet'],
      departmentIds: ['lasustech-coet-eee', 'lasustech-coet-cpe'],
      levels: ['100', '300'],
    },
    catalogue
  )
  assert.equal(groups.length, 4)

  // Round-trip parse back into matrix state
  const parsed = parseMatrixFromAudiences(groups, catalogue)
  assert.deepEqual([...parsed.levels], ['100', '300'])
  assert.deepEqual([...parsed.departmentIds], ['lasustech-coet-eee', 'lasustech-coet-cpe'])

  // Collapsed badge summary
  const summary = describeAudienceGroups(groups, catalogue)
  assert.equal(
    summary,
    'LASUSTECH · COET · Electrical Engineering, Computer Engineering · 100L, 300L'
  )

  // Matching rules: 100L EEE and 300L CPE match; 200L EEE does NOT match
  assert.equal(
    matchesAudiences(groups, {
      university_id: 'lasustech',
      college_id: 'lasustech-coet',
      department_id: 'lasustech-coet-eee',
      level: '100',
    }),
    true
  )
  assert.equal(
    matchesAudiences(groups, {
      university_id: 'lasustech',
      college_id: 'lasustech-coet',
      department_id: 'lasustech-coet-cpe',
      level: '300',
    }),
    true
  )
  assert.equal(
    matchesAudiences(groups, {
      university_id: 'lasustech',
      college_id: 'lasustech-coet',
      department_id: 'lasustech-coet-eee',
      level: '200',
    }),
    false
  )
})
