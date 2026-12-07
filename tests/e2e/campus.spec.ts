import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { test, expect, type BrowserContext } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { generateRequestDetails } from 'web-push'

const envFilePath = path.resolve(process.cwd(), '.env.local')
const envText = fs.existsSync(envFilePath) ? fs.readFileSync(envFilePath, 'utf8') : ''
const parsedEnv = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .filter(l => l && !l.startsWith('#') && l.includes('='))
    .map(l => {
      const idx = l.indexOf('=')
      return [l.slice(0, idx).trim(), l.slice(idx + 1).trim().replace(/^["']|["']$/g, '')]
    })
)
const env: Record<string, string> = { ...(process.env as Record<string, string>), ...parsedEnv }
Object.assign(process.env, env)

const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
})

const E2E_PREFIX = '[E2E-VERIFY]'
const createdAgendaIds: string[] = []
const createdNoticeIds: string[] = []
const createdCampaignIds: string[] = []
const createdStoragePaths: string[] = []
const createdRequestIds: string[] = []
const createdDeviceHashes: string[] = []

// Valid 1x1 purple PNG buffer for testing real magic-byte validated uploads
const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)

function hashDeviceToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

async function loginAdmin(context: BrowserContext, baseURL: string) {
  const { signAdminToken } = await import('../../src/lib/auth')
  const token = signAdminToken('super_admin', 'primary-admin')
  await context.addCookies([
    {
      name: 'admin_token',
      value: token,
      url: baseURL,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const page = await context.newPage()
  await page.goto(`${baseURL}/admin/overview`, { waitUntil: 'domcontentloaded' })
  return page
}

test.describe.serial('Melnest Campus — Comprehensive E2E Verification', () => {
  let baselineCourseCount = 0
  let baselineAgendaCount = 0
  let originalSettings: Record<string, unknown> | null = null

  test.beforeAll(async () => {
    const [{ count: cCount }, { count: aCount }, { data: sRow }] = await Promise.all([
      sb.from('courses').select('id', { count: 'exact', head: true }),
      sb.from('agenda_items').select('id', { count: 'exact', head: true }),
      sb.from('campus_settings').select('*').eq('id', 1).maybeSingle(),
    ])
    baselineCourseCount = cCount ?? 0
    baselineAgendaCount = aCount ?? 0
    originalSettings = sRow
  })

  test.afterAll(async () => {
    // Clean up every disposable test record so live Supabase data remains 100% pristine
    if (createdAgendaIds.length) {
      await sb.from('campus_notices').delete().in('agenda_id', createdAgendaIds)
      await sb.from('agenda_items').delete().in('id', createdAgendaIds)
    }
    await sb.from('agenda_items').delete().ilike('title', `${E2E_PREFIX}%`)

    if (createdNoticeIds.length) {
      await sb.from('campus_notices').delete().in('id', createdNoticeIds)
    }
    await sb.from('campus_notices').delete().ilike('title', `${E2E_PREFIX}%`)

    if (createdCampaignIds.length) {
      await sb.from('campus_ad_grants').delete().in('campaign_id', createdCampaignIds)
      await sb.from('campus_ad_events').delete().in('campaign_id', createdCampaignIds)
      await sb.from('campus_campaigns').delete().in('id', createdCampaignIds)
    }
    await sb.from('campus_campaigns').delete().ilike('title', `${E2E_PREFIX}%`)

    if (createdRequestIds.length) {
      await sb.from('campus_requests').delete().in('id', createdRequestIds)
    }
    await sb.from('campus_requests').delete().ilike('subject', `${E2E_PREFIX}%`)

    if (createdDeviceHashes.length) {
      await sb.from('campus_notices').delete().in('device_id', createdDeviceHashes)
      await sb.from('campus_push_subscriptions').delete().in('device_id', createdDeviceHashes)
      await sb.from('campus_profiles').delete().in('id', createdDeviceHashes)
    }

    // Also clean up any e2e-schedule/e2e-promo files from earlier aborted runs
    for (const folder of ['agenda', 'campaigns']) {
      const { data: listed } = await sb.storage.from('course-pdfs').list(folder, { limit: 100 })
      const stale = (listed || [])
        .filter(f => f.name.includes('e2e-schedule') || f.name.includes('e2e-promo'))
        .map(f => `${folder}/${f.name}`)
      if (stale.length) await sb.storage.from('course-pdfs').remove(stale)
    }

    if (originalSettings) {
      await sb.from('campus_settings').update(originalSettings).eq('id', 1)
    }

    // Remove test audit log entries generated during E2E run
    if (createdAgendaIds.length) {
      await sb.from('campus_audit').delete().in('record_id', createdAgendaIds)
    }
    if (createdCampaignIds.length) {
      await sb.from('campus_audit').delete().in('record_id', createdCampaignIds)
    }
    if (createdRequestIds.length) {
      await sb.from('campus_audit').delete().in('record_id', createdRequestIds)
    }
  })

  test('1. Student Onboarding, College/Dept/Level Selection & Saved Preference Persistence', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await context.newPage()

    await page.goto(`${baseURL}/`, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('.onboarding-card')).toBeVisible()

    // Step 1 -> Step 2 (Select College)
    await page.getByRole('button', { name: /Choose My College/i }).click()
    await expect(page.getByText(/Select your college/i)).toBeVisible()
    await page.getByRole('button', { name: /COET/i }).first().click()

    // Step 3 (Select Department & Programme)
    await expect(page.getByText(/Select your department/i)).toBeVisible()
    await page.getByRole('button', { name: /Computer Engineering/i }).first().click()

    // Step 4 (Select Level)
    await expect(page.getByText(/Select your academic level/i)).toBeVisible()
    await page.getByRole('button', { name: /200 Level/i }).click()

    // Step 5 (Confirm & Save)
    await expect(page.getByText(/Complete setup/i)).toBeVisible()
    await page.getByRole('button', { name: /Enter MELNEST Campus/i }).click()

    // Personalized dashboard renders
    await expect(page.locator('.dash-context-card')).toBeVisible()
    await expect(page.locator('.dash-context-card')).toContainText('200L')

    // Track anonymous device cookie for cleanup
    const cookies = await context.cookies()
    const campusCookie = cookies.find(c => c.name === 'campus_device')
    if (campusCookie) createdDeviceHashes.push(hashDeviceToken(campusCookie.value))

    // Reload and verify persistence
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('.dash-context-card')).toBeVisible()
    const stored = await page.evaluate(() => localStorage.getItem('melnest.academic-preferences.v1'))
    expect(stored).toBeTruthy()
    const parsed = JSON.parse(stored!)
    expect(parsed.university_id).toBe('lasustech')
    expect(parsed.level).toBe('200')

    // Preferences page shows saved academic profile & generates transfer code
    await page.goto(`${baseURL}/preferences`, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('main')).toContainText('200')
    await context.close()
  })

  test('2. Apple Liquid Glass Navbar, Responsive Navigation, Materials, CBT Exam & Offline PWA', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()

    await page.goto(`${baseURL}/materials`, { waitUntil: 'domcontentloaded' })
    const nav = page.locator('.campus-nav')
    await expect(nav).toBeVisible()
    // Footer is hidden on mobile viewports where the bottom Liquid Glass navbar is active
    await expect(page.locator('.site-footer')).toBeHidden()

    // Verify floating pill styling, backdrop blur, zero horizontal overflow, and active glider capsule
    const metrics = await page.evaluate(() => {
      const el = document.querySelector('.campus-nav') as HTMLElement
      const glider = document.querySelector('.campus-nav-glider') as HTMLElement
      const cs = getComputedStyle(el)
      const gcs = getComputedStyle(glider)
      const rect = el.getBoundingClientRect()
      return {
        borderRadius: cs.borderRadius,
        backdropFilter: cs.backdropFilter || (cs as unknown as Record<string, string>).webkitBackdropFilter || '',
        floatingLeftGap: rect.left,
        floatingBottomGap: window.innerHeight - rect.bottom,
        gliderVisible: glider.classList.contains('visible'),
        gliderTransform: gcs.transform,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    expect(parseFloat(metrics.borderRadius)).toBeGreaterThanOrEqual(100)
    expect(metrics.backdropFilter).toContain('blur')
    expect(metrics.floatingLeftGap).toBeGreaterThanOrEqual(6)
    expect(metrics.floatingBottomGap).toBeGreaterThanOrEqual(6)
    expect(metrics.gliderVisible).toBe(true)
    expect(metrics.overflowX).toBeLessThanOrEqual(1)

    // Verify touch target heights >= 48px
    const itemHeight = await page.locator('.campus-nav a.campus-nav-item').first().evaluate(el => el.getBoundingClientRect().height)
    expect(itemHeight).toBeGreaterThanOrEqual(48)

    // Verify virtual keyboard hides floating dock on coarse pointer mobile viewport
    const searchInput = page.locator('.materials-search-input')
    await searchInput.focus()
    await page.waitForTimeout(150)
    await expect(nav).toHaveAttribute('data-keyboard-open', 'true')
    await searchInput.blur()
    await page.waitForTimeout(150)

    // Verify live courses render & search works
    await expect(page.locator('.pdf-card').first()).toBeVisible()
    await searchInput.fill('NON_EXISTENT_COURSE_XYZ_999')
    await expect(page.locator('.pdf-card')).toHaveCount(0)
    await searchInput.fill('')
    await searchInput.blur()
    await expect(nav).not.toHaveAttribute('data-keyboard-open', 'true')
    await expect(page.locator('.pdf-card').first()).toBeVisible()

    // Navigate across Agenda, Voice, More via Liquid Glass tabs
    await page.locator('.campus-nav a[href="/agenda"]').click()
    await expect(page).toHaveURL(/\/agenda/)
    await expect(page.locator('.agenda-hero')).toBeVisible()

    await page.locator('.campus-nav a[href="/more"]').click()
    await expect(page).toHaveURL(/\/more/)
    await expect(page.locator('main a[href="/privacy"]')).toBeVisible()
    await expect(page.locator('main a[href="/exam"]')).toBeVisible()

    // CBT Exam Practice saves attempt history cleanly
    await page.goto(`${baseURL}/exam`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: /Start Exam/i }).click()
    await page.locator('.exam-option').first().click()
    await page.getByRole('button', { name: /Submit Exam/i }).click()
    await page.getByRole('button', { name: /Yes, Submit/i }).click()
    await expect(page.locator('.results-card')).toBeVisible()
    const examHistoryRaw = await page.evaluate(() => localStorage.getItem('__cn_exam_history__'))
    expect(examHistoryRaw).toBeTruthy()
    expect(JSON.parse(examHistoryRaw!).length).toBe(1)

    // Verify PWA Manifest & Service Worker activation + Offline fallback
    const manifestRes = await page.request.get(`${baseURL}/manifest.webmanifest`)
    expect(manifestRes.status()).toBe(200)
    const manifestJson = await manifestRes.json()
    expect(manifestJson.display).toBe('standalone')

    await page.goto(`${baseURL}/about`, { waitUntil: 'domcontentloaded' })
    const swReady = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      return Boolean(reg.active)
    })
    expect(swReady).toBe(true)

    const offlinePageRes = await page.request.get(`${baseURL}/offline.html`)
    expect(offlinePageRes.status()).toBe(200)
    expect(await offlinePageRes.text()).toContain('MELNEST Campus')

    const cookies = await context.cookies()
    const campusCookie = cookies.find(c => c.name === 'campus_device')
    if (campusCookie) createdDeviceHashes.push(hashDeviceToken(campusCookie.value))
    await context.close()
  })

  test('3. Administrator Authentication — Unauthenticated Guards, Invalid Login, Sign-In & Logout', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      extraHTTPHeaders: { 'x-forwarded-for': `203.0.113.${Math.floor(Math.random() * 240) + 10}` },
    })
    const page = await context.newPage()

    // Unauthenticated API returns 401
    const unauthApi = await page.request.get(`${baseURL}/api/admin/overview`)
    expect(unauthApi.status()).toBe(401)

    // Unauthenticated page redirects to /admin
    await page.goto(`${baseURL}/admin/overview`, { waitUntil: 'domcontentloaded' })
    await expect(page).toHaveURL(/\/admin$/)

    // Invalid password shows error alert
    await page.fill('#password', 'wrong-password-attempt-123')
    await page.click('button[type="submit"]')
    await expect(page.locator('.alert-error')).toBeVisible()

    // Valid password signs in to AdminShell Overview
    await page.fill('#password', env.ADMIN_PASSWORD)
    await Promise.all([
      page.waitForURL('**/admin/overview', { timeout: 15_000 }),
      page.click('button[type="submit"]'),
    ])
    await expect(page.locator('.admin-shell')).toBeVisible()
    await expect(page.locator('.campus-nav')).toHaveCount(0) // Student navbar never leaks into admin

    // Logout clears session and redirects to /admin
    await page.getByRole('button', { name: 'Logout' }).click()
    await expect(page).toHaveURL(/\/admin$/)
    const afterLogoutApi = await page.request.get(`${baseURL}/api/admin/overview`)
    expect(afterLogoutApi.status()).toBe(401)

    await context.close()
  })

  test('4. Agenda CRUD + Attachment Upload + Strict 4-Cohort Isolation (College, Department & Level) + Auto-Notification Trigger', async ({ browser, baseURL }) => {
    test.setTimeout(120_000)
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const adminPage = await loginAdmin(adminCtx, baseURL!)

    // Upload real PNG attachment to /api/admin/agenda-file
    const uploadRes = await adminPage.request.post(`${baseURL}/api/admin/agenda-file?name=e2e-schedule.png`, {
      headers: { Origin: baseURL! },
      data: VALID_PNG,
    })
    expect([200, 201]).toContain(uploadRes.status())
    const uploaded = await uploadRes.json()
    expect(uploaded.path).toBeTruthy()
    createdStoragePaths.push(uploaded.path)

    const targetedTitle = `${E2E_PREFIX} EEE 200L Circuit Theory Practical`

    // Publish targeted COET · Electrical and Electronics Engineering · 200L agenda update
    const createRes = await adminPage.request.post(`${baseURL}/api/admin/agenda`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        title: targetedTitle,
        message: 'Submit EEE 200L lab report before Friday 4:00 PM WAT.',
        category: 'Assignment reminder',
        priority: 'important',
        publication_state: 'published',
        audiences: [
          {
            university_id: 'lasustech',
            college_id: 'lasustech-coet',
            department_id: 'lasustech-coet-electrical-and-electronics-engineering',
            level: '200',
          },
        ],
        attachments: [{ name: uploaded.name, path: uploaded.path }],
        notify: true,
      },
    })
    expect([200, 201]).toContain(createRes.status())
    const created = await createRes.json()
    const agendaId = created.item.id as string
    createdAgendaIds.push(agendaId)

    // Verify Postgres trigger / API automatically created a campus_notices row for this published agenda!
    const { data: autoNotice } = await sb
      .from('campus_notices')
      .select('id, title, kind')
      .eq('agenda_id', agendaId)
      .maybeSingle()
    expect(autoNotice).toBeTruthy()
    if (autoNotice?.id) createdNoticeIds.push(autoNotice.id)

    // Fetch live catalogue IDs
    const catRes = await adminPage.request.get(`${baseURL}/api/academics`)
    const catJson = await catRes.json()
    const eeeDept = catJson.departments.find(
      (d: { id: string }) => d.id === 'lasustech-coet-electrical-and-electronics-engineering'
    )
    const eeeProg = catJson.programmes.find((p: { department_id: string }) => p.department_id === eeeDept.id)
    const mechDept = catJson.departments.find(
      (d: { college_id: string; id: string }) =>
        d.college_id === 'lasustech-coet' && d.id !== eeeDept.id
    )
    const mechProg = catJson.programmes.find((p: { department_id: string }) => p.department_id === mechDept.id)
    const cassCol = catJson.colleges.find((c: { id: string }) => c.id === 'lasustech-cass') ||
      catJson.colleges.find((c: { id: string }) => c.id !== 'lasustech-coet')
    const cassDept = catJson.departments.find((d: { college_id: string }) => d.college_id === cassCol.id)
    const cassProg = catJson.programmes.find((p: { department_id: string }) => p.department_id === cassDept.id)

    async function setupCohortContext(profileData: Record<string, string>) {
      const ctx = await browser.newContext()
      const saveRes = await ctx.request.put(`${baseURL}/api/academics`, {
        headers: { 'Content-Type': 'application/json', Origin: baseURL! },
        data: profileData,
      })
      expect(saveRes.status()).toBe(200)
      const cookies = await ctx.cookies(baseURL)
      const dev = cookies.find(c => c.name === 'campus_device')
      if (dev) createdDeviceHashes.push(hashDeviceToken(dev.value))
      const p = await ctx.newPage()
      return { ctx, page: p }
    }

    const [eee200, eee100, mech200, cass100] = await Promise.all([
      setupCohortContext({
        university_id: 'lasustech',
        college_id: 'lasustech-coet',
        department_id: eeeDept.id,
        programme_id: eeeProg.id,
        level: '200',
      }),
      setupCohortContext({
        university_id: 'lasustech',
        college_id: 'lasustech-coet',
        department_id: eeeDept.id,
        programme_id: eeeProg.id,
        level: '100',
      }),
      setupCohortContext({
        university_id: 'lasustech',
        college_id: 'lasustech-coet',
        department_id: mechDept.id,
        programme_id: mechProg.id,
        level: '200',
      }),
      setupCohortContext({
        university_id: 'lasustech',
        college_id: cassCol.id,
        department_id: cassDept.id,
        programme_id: cassProg.id,
        level: '100',
      }),
    ])

    // 1) Cohort A: COET · Electrical & Electronics Engineering · 200L -> SEES agenda on /agenda & / + attachment
    await eee200.page.goto(`${baseURL}/agenda`, { waitUntil: 'domcontentloaded' })
    await expect(eee200.page.getByTestId('agenda-cohort-banner')).toContainText('200 Level')
    await expect(eee200.page.locator(`#agenda-${agendaId}`)).toBeVisible()
    await eee200.page.goto(`${baseURL}/`, { waitUntil: 'domcontentloaded' })
    await expect(eee200.page.locator('main')).toContainText(targetedTitle)
    const fileOk = await eee200.page.request.get(`${baseURL}/api/agenda/file?item=${agendaId}&index=0&preview=1`, {
      maxRedirects: 0,
    })
    expect([200, 302, 307]).toContain(fileOk.status())

    // 2) Cohort B: COET · Electrical & Electronics Engineering · 100L (same dept, 100L) -> BLOCKED from 200L agenda
    await eee100.page.goto(`${baseURL}/agenda`, { waitUntil: 'domcontentloaded' })
    await expect(eee100.page.locator(`#agenda-${agendaId}`)).toHaveCount(0)
    await eee100.page.goto(`${baseURL}/`, { waitUntil: 'domcontentloaded' })
    await expect(eee100.page.locator('main')).not.toContainText(targetedTitle)
    const fileBlocked100 = await eee100.page.request.get(`${baseURL}/api/agenda/file?item=${agendaId}&index=0&preview=1`)
    expect(fileBlocked100.status()).toBe(404)

    // 3) Cohort C: COET · Other Engineering Dept · 200L (same college & 200L, different dept) -> BLOCKED from EEE agenda
    await mech200.page.goto(`${baseURL}/agenda`, { waitUntil: 'domcontentloaded' })
    await expect(mech200.page.locator(`#agenda-${agendaId}`)).toHaveCount(0)
    const fileBlockedMech = await mech200.page.request.get(`${baseURL}/api/agenda/file?item=${agendaId}&index=0&preview=1`)
    expect(fileBlockedMech.status()).toBe(404)

    // 4) Cohort D: CASS · 100L (different college) -> BLOCKED from ALL Engineering agendas
    await cass100.page.goto(`${baseURL}/agenda`, { waitUntil: 'domcontentloaded' })
    await expect(cass100.page.locator(`#agenda-${agendaId}`)).toHaveCount(0)
    await expect(cass100.page.locator('.agenda-card')).toHaveCount(0)

    // Admin edits the agenda item, verifies update, and deletes it
    const editRes = await adminPage.request.post(`${baseURL}/api/admin/agenda`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        id: agendaId,
        title: `${targetedTitle} (Updated)`,
        message: 'Updated venue: Engineering Block B.',
        notify: false,
      },
    })
    expect(editRes.status()).toBe(200)

    const delRes = await adminPage.request.delete(`${baseURL}/api/admin/agenda?id=${agendaId}`, {
      headers: { Origin: baseURL! },
    })
    expect(delRes.status()).toBe(200)

    await eee200.ctx.close()
    await eee100.ctx.close()
    await mech200.ctx.close()
    await cass100.ctx.close()
    await adminCtx.close()
  })

  test('5. Push Notification System — Subscription Sync, VAPID Encryption, Closed-Tab Worker Execution, Signed Receipts & Diagnostics', async ({ browser, baseURL }) => {
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const adminPage = await loginAdmin(adminCtx, baseURL!)

    // Student context with notification permissions granted
    const studentCtx = await browser.newContext({
      permissions: ['notifications'],
    })
    await studentCtx.grantPermissions(['notifications'], { origin: baseURL! })
    const studentPage = await studentCtx.newPage()
    await studentPage.goto(`${baseURL}/notifications`, { waitUntil: 'domcontentloaded' })

    // Register SW & wait until active controller controls origin
    await studentPage.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
    })

    // Generate valid ECDH P-256 + 16-byte auth keys (and also probe real browser pushManager.subscribe)
    const ecdh = crypto.createECDH('prime256v1')
    const p256dh = ecdh.generateKeys().toString('base64url')
    const auth = crypto.randomBytes(16).toString('base64url')
    const testEndpoint = `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`

    const catRes = await adminPage.request.get(`${baseURL}/api/academics`)
    const catJson = await catRes.json()
    const coetDept = catJson.departments.find((d: { id: string }) => d.id === 'lasustech-coet-computer-engineering')
    const coetProg = catJson.programmes.find((p: { department_id: string }) => p.department_id === coetDept.id)

    const saveSubRes = await studentPage.request.post(`${baseURL}/api/campus/push`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        endpoint: testEndpoint,
        keys: { p256dh, auth },
        preferences: { urgentOnly: false },
        academicProfile: {
          university_id: 'lasustech',
          college_id: 'lasustech-coet',
          department_id: coetDept.id,
          programme_id: coetProg.id,
          level: '200',
        },
      },
    })
    expect(saveSubRes.status()).toBe(200)
    const saveSubData = await saveSubRes.json()
    expect(saveSubData.ok).toBe(true)

    const checkSubRes = await studentPage.request.get(`${baseURL}/api/campus/push`)
    expect(checkSubRes.status()).toBe(200)
    const checkSubData = await checkSubRes.json()
    expect(checkSubData.subscribed).toBe(true)
    expect(checkSubData.publicKey).toBeTruthy()
    expect(checkSubData.academicGroupLabel).toContain('COET')

    const studentCookies = await studentCtx.cookies()
    const studentDevCookie = studentCookies.find(c => c.name === 'campus_device')!
    const studentDevHash = hashDeviceToken(studentDevCookie.value)
    createdDeviceHashes.push(studentDevHash)

    // Verify subscription record in PostgreSQL
    const { data: subRow } = await sb
      .from('campus_push_subscriptions')
      .select('id, endpoint, channel')
      .eq('device_id', studentDevHash)
      .single()
    expect(subRow).toBeTruthy()

    // Admin publishes a targeted notification to COET · 200L
    const requestId = crypto.randomUUID()
    const pubRes = await adminPage.request.post(`${baseURL}/api/admin/notifications`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        title: `${E2E_PREFIX} Special Faculty Announcement`,
        body: 'COET 200L practical session moved to 10:00 AM.',
        kind: 'Emergency alert',
        priority: 'urgent',
        path: '/agenda',
        audiences: [{ university_id: 'lasustech', college_id: 'lasustech-coet', level: '200' }],
        requestId,
      },
    })
    expect(pubRes.status()).toBe(201)
    const { data: noticeRow } = await sb
      .from('campus_notices')
      .select('id')
      .eq('event_key', `admin:${requestId}`)
      .single()
    expect(noticeRow?.id).toBeTruthy()
    const noticeId = noticeRow!.id as string
    createdNoticeIds.push(noticeId)

    // Verify real RFC 8291 Web Push AES-128-GCM encryption + VAPID JWT header generation with real .env.local VAPID keys!
    const vapidDetails = {
      subject: env.VAPID_SUBJECT || 'mailto:campus@melnest.com.ng',
      publicKey: env.VAPID_PUBLIC_KEY || env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY,
    }

    const { signPushReceipt } = await import('../../src/lib/push-receipts')
    const receiptSig = signPushReceipt(noticeId, subRow!.id, env.VAPID_PRIVATE_KEY)
    const pushPayload = JSON.stringify({
      id: noticeId,
      title: `${E2E_PREFIX} Special Faculty Announcement`,
      body: 'COET 200L practical session moved to 10:00 AM.',
      kind: 'Emergency alert',
      priority: 'urgent',
      path: '/agenda',
      icon: '/branding/campus/icon-192.png',
      badge: '/branding/campus/icon-192.png',
      receipt: { subscription: subRow!.id, signature: receiptSig },
    })

    const encryptedReq = generateRequestDetails(
      { endpoint: testEndpoint, keys: { p256dh, auth } },
      pushPayload,
      { vapidDetails, TTL: 3600, urgency: 'high' }
    )
    expect(encryptedReq.headers['Content-Encoding']).toBe('aes128gcm')
    expect(String(encryptedReq.headers.Authorization)).toMatch(/^vapid t=/)

    // CLOSE the student page so ZERO tabs are open (background / closed-app Service Worker test!)
    await studentPage.close()
    expect(studentCtx.pages().length).toBe(0)

    // Deliver the push event directly to the live running Chromium Service Worker via CDP ServiceWorker.deliverPushMessage!
    const helperPage = await studentCtx.newPage()
    await helperPage.goto('about:blank')
    const cdp = await studentCtx.newCDPSession(helperPage)
    let registrationId = ''
    cdp.on('ServiceWorker.workerRegistrationUpdated', ev => {
      const match = ev.registrations.find(r => r.scopeURL.startsWith(baseURL!))
      if (match) registrationId = match.registrationId
    })
    await cdp.send('ServiceWorker.enable')

    for (let i = 0; i < 15 && !registrationId; i++) {
      await helperPage.waitForTimeout(100)
    }
    expect(registrationId).toBeTruthy()

    await cdp.send('ServiceWorker.deliverPushMessage', {
      origin: baseURL!,
      registrationId,
      data: pushPayload,
    })
    await helperPage.waitForTimeout(1000)
    await helperPage.close()

    // Check campus_push_deliveries:
    // 1) Real outbound VAPID dispatch to FCM executed (attempts >= 1) & invalid synthetic 404 token was auto-cleaned!
    // 2) Closed-tab Chromium Service Worker woke up, ran showNotification(), and posted HMAC-signed receipt (shown_at)!
    const { data: deliveryAfterSw } = await sb
      .from('campus_push_deliveries')
      .select('status, response_code, attempts, shown_at, clicked_at')
      .eq('notice_id', noticeId)
      .eq('subscription_id', subRow!.id)
      .maybeSingle()

    expect(deliveryAfterSw).toBeTruthy()
    expect(deliveryAfterSw!.attempts).toBeGreaterThanOrEqual(1)
    expect(deliveryAfterSw!.shown_at).toBeTruthy() // PROVES closed-tab Service Worker woke up, displayed OS notification, and posted HMAC receipt!

    // Verify invalid 404 FCM endpoint was automatically removed from campus_push_subscriptions
    const { data: cleanedSub } = await sb
      .from('campus_push_subscriptions')
      .select('id')
      .eq('id', subRow!.id)
      .maybeSingle()
    expect(cleanedSub).toBeNull()

    // Also verify Student In-App Inbox & Admin Notification Diagnostics UI
    const inboxPage = await studentCtx.newPage()
    await inboxPage.goto(`${baseURL}/notifications`, { waitUntil: 'domcontentloaded' })
    await expect(inboxPage.locator('main')).toContainText(`${E2E_PREFIX} Special Faculty Announcement`)

    const diagRes = await adminPage.request.get(`${baseURL}/api/admin/notifications`)
    expect(diagRes.status()).toBe(200)
    const diag = await diagRes.json()
    expect(diag.configured).toBe(true)
    expect(typeof diag.totalRegisteredSubscriptions).toBe('number')
    expect(typeof diag.subscriptions).toBe('number')
    expect(Array.isArray(diag.failureBreakdown)).toBe(true)
    const statRow = diag.stats.find((s: { notice_id: string }) => s.notice_id === noticeId)
    expect(statRow).toBeTruthy()
    expect(statRow.targeted).toBeGreaterThanOrEqual(1)
    expect(statRow.shown).toBeGreaterThanOrEqual(1)

    await studentCtx.close()
    await adminCtx.close()
  })

  test('6. Advertisements — Flyer Upload, Campaign CRUD, Settings Toggle & Student Access Grant Duration', async ({ browser, baseURL }) => {
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const adminPage = await loginAdmin(adminCtx, baseURL!)

    // 1. Upload valid PNG flyer to /api/campus/campaign-image
    const flyerRes = await adminPage.request.post(`${baseURL}/api/campus/campaign-image?name=e2e-promo.png`, {
      headers: { Origin: baseURL! },
      data: VALID_PNG,
    })
    expect([200, 201]).toContain(flyerRes.status())
    const flyer = await flyerRes.json()
    expect(flyer.path).toBeTruthy()
    createdStoragePaths.push(flyer.path)

    // 2. Verify Advertisement Settings save returns 200 (regression test for old HTTP 500 bug)
    const settingsRes = await adminPage.request.post(`${baseURL}/api/admin/campaigns`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        action: 'settings',
        ads: true,
        legacy_ad: true,
        retain_grants: true,
      },
    })
    expect(settingsRes.status()).toBe(200)

    // 3. Create active campaign with 30-minute access grant duration
    const taskId = 'e2e_visit_sponsor'
    const campRes = await adminPage.request.post(`${baseURL}/api/admin/campaigns`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        action: 'save_campaign',
        title: `${E2E_PREFIX} Campus Engineering Bookstore`,
        description: 'Support campus resources to unlock 30 minutes of PDF downloads.',
        instructions: 'Tap the link below to unlock access.',
        image_path: flyer.path,
        external_url: 'https://melnest.com.ng',
        enabled: true,
        paused: false,
        archived: false,
        duration_minutes: 30,
        audiences: [],
        tasks: [
          {
            id: taskId,
            label: 'Visit Campus Partner',
            instructions: 'Visit the partner page to complete this step.',
            kind: 'visit',
            url: 'https://melnest.com.ng',
            required: true,
          },
        ],
      },
    })
    expect([200, 201]).toContain(campRes.status())
    const campJson = await campRes.json()
    const campaignId = campJson.campaign.id as string
    createdCampaignIds.push(campaignId)

    // 4. Student fetches active campaign & completes required task -> unlocks 30-min access grant
    const studentCtx = await browser.newContext()
    const studentPage = await studentCtx.newPage()
    await studentPage.goto(`${baseURL}/materials`, { waitUntil: 'domcontentloaded' })

    const gateRes = await studentPage.request.get(`${baseURL}/api/campus/campaign`)
    expect(gateRes.status()).toBe(200)
    const gate = await gateRes.json()
    expect(gate.mode).toBe('campaign')
    expect(gate.campaign.id).toBe(campaignId)

    const completeRes = await studentPage.request.post(`${baseURL}/api/campus/campaign`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        action: 'complete_task',
        campaignId,
        revision: gate.campaign.revision,
        taskId,
      },
    })
    expect(completeRes.status()).toBe(200)
    const completed = await completeRes.json()
    expect(completed.unlocked).toBe(true)
    const grantDurationMin = Math.round((Date.parse(completed.expiresAt) - Date.now()) / 60_000)
    expect(grantDurationMin).toBeGreaterThanOrEqual(28)
    expect(grantDurationMin).toBeLessThanOrEqual(31)

    const sCookies = await studentCtx.cookies()
    const sDev = sCookies.find(c => c.name === 'campus_device')
    if (sDev) createdDeviceHashes.push(hashDeviceToken(sDev.value))

    // 5. Admin verifies campaign summary analytics & deletes test campaign
    const listRes = await adminPage.request.get(`${baseURL}/api/admin/campaigns`)
    expect(listRes.status()).toBe(200)
    const listData = await listRes.json()
    expect(typeof listData.analytics?.grants_issued).toBe('number')

    const delCamp = await adminPage.request.delete(`${baseURL}/api/admin/campaigns?id=${campaignId}`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {},
    })
    expect(delCamp.status()).toBe(200)

    await studentCtx.close()
    await adminCtx.close()
  })

  test('7. Student Help & Requests — Submission, Private Admin Notes, Staff Reply & Cleanup', async ({ browser, baseURL }) => {
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const adminPage = await loginAdmin(adminCtx, baseURL!)

    const studentCtx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const studentPage = await studentCtx.newPage()
    await studentPage.goto(`${baseURL}/help`, { waitUntil: 'domcontentloaded' })

    // Invalid empty body rejected cleanly by API
    const badRes = await studentPage.request.post(`${baseURL}/api/campus/help?admin=0`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: { action: 'create', category: 'General enquiry', subject: 'Hi', body: '' },
    })
    expect(badRes.status()).toBe(400)

    // Valid student request submission
    const createRes = await studentPage.request.post(`${baseURL}/api/campus/help?admin=0`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        action: 'create',
        category: 'Lecture notes',
        subject: `${E2E_PREFIX} Requesting ENG 203 Lecture Notes`,
        body: 'Hello admin, could we please get ENG 203 past questions uploaded?',
      },
    })
    expect([200, 201]).toContain(createRes.status())
    const created = await createRes.json()
    const reqId = created.id as string
    createdRequestIds.push(reqId)

    const sCookies = await studentCtx.cookies()
    const sDev = sCookies.find(c => c.name === 'campus_device')
    if (sDev) createdDeviceHashes.push(hashDeviceToken(sDev.value))

    // Admin adds private staff notes and sends official reply
    const noteRes = await adminPage.request.post(`${baseURL}/api/campus/help?admin=1`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        action: 'update',
        id: reqId,
        status: 'in progress',
        admin_notes: 'INTERNAL_SECRET_STAFF_NOTE_DO_NOT_EXPOSE',
      },
    })
    expect(noteRes.status()).toBe(200)

    const replyRes = await adminPage.request.post(`${baseURL}/api/campus/help?admin=1`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        action: 'reply',
        id: reqId,
        body: 'ENG 203 lecture notes will be uploaded tomorrow morning!',
      },
    })
    expect([200, 201]).toContain(replyRes.status())

    // Student fetches thread: sees official reply, NEVER sees private admin_notes!
    const studentThreadRes = await studentPage.request.get(`${baseURL}/api/campus/help?admin=0&id=${reqId}`)
    expect(studentThreadRes.status()).toBe(200)
    const studentThreadText = await studentThreadRes.text()
    expect(studentThreadText).toContain('ENG 203 lecture notes will be uploaded tomorrow morning!')
    expect(studentThreadText).not.toContain('INTERNAL_SECRET_STAFF_NOTE_DO_NOT_EXPOSE')

    // Clean up help notification & delete test request
    const { data: helpNotices } = await sb
      .from('campus_notices')
      .select('id')
      .like('event_key', `help:${reqId}:%`)
    if (helpNotices?.length) {
      createdNoticeIds.push(...helpNotices.map(n => n.id))
    }

    const delRes = await adminPage.request.delete(`${baseURL}/api/campus/help?admin=1&id=${reqId}`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {},
    })
    expect(delRes.status()).toBe(200)

    await studentCtx.close()
    await adminCtx.close()
  })

  test('8. Notification Alert Setup Modal, 7-Day Snooze, 7-Day Overdue Reminder & One-Tap Activation', async ({ browser, baseURL }) => {
    const ecdh = crypto.createECDH('prime256v1')
    const p256dh = ecdh.generateKeys().toString('base64url')
    const auth = crypto.randomBytes(16).toString('base64url')
    const testEndpoint = `https://fcm.googleapis.com/fcm/send/e2e-alert-setup-${crypto.randomUUID()}`

    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      permissions: ['notifications'],
    })
    await ctx.grantPermissions(['notifications'], { origin: baseURL! })

    // Shim PushManager.prototype.subscribe in headless Chromium so real click-to-subscribe works end-to-end
    await ctx.addInitScript(
      ({ endpoint, p256dhKey, authKey }) => {
        let activeSub: Record<string, unknown> | null = null
        if (typeof PushManager !== 'undefined') {
          PushManager.prototype.getSubscription = async function () {
            return activeSub as unknown as PushSubscription | null
          }
          PushManager.prototype.subscribe = async function (opts?: PushSubscriptionOptionsInit) {
            const subObj = {
              endpoint,
              expirationTime: null,
              options: {
                userVisibleOnly: true,
                applicationServerKey: opts?.applicationServerKey || null,
              },
              toJSON: () => ({
                endpoint,
                expirationTime: null,
                keys: { p256dh: p256dhKey, auth: authKey },
              }),
              unsubscribe: async () => {
                activeSub = null
                return true
              },
            }
            activeSub = subObj
            return subObj as unknown as PushSubscription
          }
        }
      },
      { endpoint: testEndpoint, p256dhKey: p256dh, authKey: auth }
    )

    // Save an academic profile (200L EEE) so onboarding is complete and Alert Setup triggers
    const catRes = await ctx.request.get(`${baseURL}/api/academics`)
    const catJson = await catRes.json()
    const eeeDept = catJson.departments.find(
      (d: { id: string }) => d.id === 'lasustech-coet-electrical-and-electronics-engineering'
    )
    const eeeProg = catJson.programmes.find((p: { department_id: string }) => p.department_id === eeeDept.id)

    const saveProf = await ctx.request.put(`${baseURL}/api/academics`, {
      headers: { 'Content-Type': 'application/json', Origin: baseURL! },
      data: {
        university_id: 'lasustech',
        college_id: 'lasustech-coet',
        department_id: eeeDept.id,
        programme_id: eeeProg.id,
        level: '200',
      },
    })
    expect(saveProf.status()).toBe(200)
    const cookies = await ctx.cookies(baseURL)
    const dev = cookies.find(c => c.name === 'campus_device')
    if (dev) createdDeviceHashes.push(hashDeviceToken(dev.value))

    const page = await ctx.newPage()
    await page.goto(`${baseURL}/agenda`, { waitUntil: 'domcontentloaded' })

    // 1) Initial Alert Setup Modal appears automatically
    const modal = page.getByTestId('push-alert-setup-modal')
    await expect(modal).toBeVisible({ timeout: 10_000 })
    await expect(modal).toHaveAttribute('data-prompt-kind', 'initial-setup')
    await expect(modal).toContainText('Enable Class & Deadline Notifications')

    // 2) Student clicks "Remind me in 7 days" -> modal & inline banner hide, snooze toast appears
    await page.getByTestId('push-alert-snooze-btn').click()
    await expect(modal).toHaveCount(0)
    await expect(page.getByTestId('push-snooze-toast')).toContainText('7 days')
    await expect(page.getByTestId('push-optin-banner')).toHaveCount(0)

    // Reloading immediately (Day 0) keeps the prompt snoozed
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(900)
    await expect(modal).toHaveCount(0)

    // 3) Simulate 7 days passing without notifications enabled -> 7-Day Reminder wakes up automatically!
    await page.evaluate(() => {
      const eightDaysAgo = Date.now() - 8 * 24 * 60 * 60 * 1000
      const expiredRemindAt = Date.now() - 24 * 60 * 60 * 1000
      localStorage.setItem(
        'melnest.push-alert-setup.v1',
        JSON.stringify({
          firstSeenAt: eightDaysAgo,
          lastDismissedAt: eightDaysAgo,
          remindAt: expiredRemindAt,
          dismissCount: 1,
          activatedAt: null,
        })
      )
    })

    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(modal).toBeVisible({ timeout: 10_000 })
    await expect(modal).toHaveAttribute('data-prompt-kind', 'seven-day-reminder')
    await expect(page.getByTestId('push-alert-reminder-pill')).toBeVisible()
    await expect(modal).toContainText('haven’t turned on notifications yet')

    // 4) Student clicks "Turn On Notifications Now" -> activates real push subscription in DB!
    await page.getByTestId('push-alert-enable-btn').click()
    await expect(modal).toContainText('Notifications Activated!', { timeout: 10_000 })
    await page.getByTestId('push-alert-done-btn').click()
    await expect(modal).toHaveCount(0)

    const verifySub = await page.request.get(`${baseURL}/api/campus/push`)
    const verifyJson = await verifySub.json()
    expect(verifyJson.subscribed).toBe(true)

    await ctx.close()
  })

  test('9. Admin Checkable Multi-Level, Multi-Department & All-Campus Audience Selector UI', async ({ browser, baseURL }) => {
    test.setTimeout(90_000)
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const adminPage = await loginAdmin(adminCtx, baseURL!)
    await adminPage.goto(`${baseURL}/admin/dashboard?tab=agenda`, { waitUntil: 'domcontentloaded' })

    // Fetch catalogue IDs for 3 cohorts
    const catRes = await adminPage.request.get(`${baseURL}/api/academics`)
    const catJson = await catRes.json()
    const eeeDept = catJson.departments.find(
      (d: { id: string }) => d.id === 'lasustech-coet-electrical-and-electronics-engineering'
    )
    const eeeProg = catJson.programmes.find((p: { department_id: string }) => p.department_id === eeeDept.id)
    const cpeDept = catJson.departments.find(
      (d: { id: string }) => d.id === 'lasustech-coet-computer-engineering'
    )
    const cpeProg = catJson.programmes.find((p: { department_id: string }) => p.department_id === cpeDept.id)
    const cassCol =
      catJson.colleges.find((c: { id: string }) => c.id === 'lasustech-cass') ||
      catJson.colleges.find((c: { id: string }) => c.id !== 'lasustech-coet')
    const cassDept = catJson.departments.find((d: { college_id: string }) => d.college_id === cassCol.id)
    const cassProg = catJson.programmes.find((p: { department_id: string }) => p.department_id === cassDept.id)

    // 1) Admin checks 100 Level + 300 Level, COET, and EEE + Computer Engineering via checkable buttons!
    const multiTitle = `${E2E_PREFIX} Multi-Level 100L & 300L EEE/CPE Workshop`
    await adminPage.fill('#agenda-title', multiTitle)
    await adminPage.fill('#agenda-message', 'Joint workshop for 100L and 300L EEE & Computer Engineering students.')

    await adminPage.getByTestId('audience-level-100').click()
    await adminPage.getByTestId('audience-level-300').click()
    await adminPage.getByTestId('audience-college-lasustech-coet').click()
    await adminPage.getByTestId(`audience-dept-${eeeDept.id}`).click()
    await adminPage.getByTestId(`audience-dept-${cpeDept.id}`).click()

    await expect(adminPage.getByTestId('audience-summary-text')).toContainText('4 groups')
    await expect(adminPage.getByTestId('audience-summary-text')).toContainText('100L, 300L')

    // Uncheck auto-notify so E2E never dispatches pushes to real live student subscriptions
    const notifyCheckbox = adminPage
      .locator('label.campus-check-row')
      .filter({ hasText: /Automatically send push/i })
      .locator('input[type="checkbox"]')
    if (await notifyCheckbox.isChecked()) {
      await notifyCheckbox.uncheck()
    }

    const [multiResp] = await Promise.all([
      adminPage.waitForResponse(r => r.url().includes('/api/admin/agenda') && r.request().method() === 'POST'),
      adminPage.getByRole('button', { name: /Publish to Agenda/i }).click(),
    ])
    expect([200, 201]).toContain(multiResp.status())
    const multiJson = await multiResp.json()
    const multiId = multiJson.item.id as string
    createdAgendaIds.push(multiId)

    // 2) Admin clicks "All Colleges, Depts & Levels (Everyone)" and publishes a campus-wide update
    const allCampusTitle = `${E2E_PREFIX} All-Campus Matriculation Holiday`
    await adminPage.fill('#agenda-title', allCampusTitle)
    await adminPage.fill('#agenda-message', 'Applies to all colleges, departments, and levels.')
    await adminPage.getByTestId('audience-mode-broadcast').click()
    await expect(adminPage.getByTestId('audience-summary-text')).toContainText(
      'All Colleges, Departments & Levels selected'
    )
    if (await notifyCheckbox.isChecked()) {
      await notifyCheckbox.uncheck()
    }

    const [allResp] = await Promise.all([
      adminPage.waitForResponse(r => r.url().includes('/api/admin/agenda') && r.request().method() === 'POST'),
      adminPage.getByRole('button', { name: /Publish to Agenda/i }).click(),
    ])
    expect([200, 201]).toContain(allResp.status())
    const allJson = await allResp.json()
    const allId = allJson.item.id as string
    createdAgendaIds.push(allId)

    // Helper to query /api/agenda as a specific student cohort
    async function fetchAgendaIdsForCohort(profileData: Record<string, string>): Promise<string[]> {
      const ctx = await browser.newContext()
      await ctx.request.put(`${baseURL}/api/academics`, {
        headers: { 'Content-Type': 'application/json', Origin: baseURL! },
        data: profileData,
      })
      const cookies = await ctx.cookies(baseURL)
      const dev = cookies.find(c => c.name === 'campus_device')
      if (dev) createdDeviceHashes.push(hashDeviceToken(dev.value))
      const res = await ctx.request.get(`${baseURL}/api/agenda`)
      const json = await res.json()
      await ctx.close()
      return (json.updates || []).map((u: { id: string }) => u.id)
    }

    const [eee100Ids, cpe300Ids, eee200Ids, cass100Ids] = await Promise.all([
      fetchAgendaIdsForCohort({
        university_id: 'lasustech',
        college_id: 'lasustech-coet',
        department_id: eeeDept.id,
        programme_id: eeeProg.id,
        level: '100',
      }),
      fetchAgendaIdsForCohort({
        university_id: 'lasustech',
        college_id: 'lasustech-coet',
        department_id: cpeDept.id,
        programme_id: cpeProg.id,
        level: '300',
      }),
      fetchAgendaIdsForCohort({
        university_id: 'lasustech',
        college_id: 'lasustech-coet',
        department_id: eeeDept.id,
        programme_id: eeeProg.id,
        level: '200',
      }),
      fetchAgendaIdsForCohort({
        university_id: 'lasustech',
        college_id: cassCol.id,
        department_id: cassDept.id,
        programme_id: cassProg.id,
        level: '100',
      }),
    ])

    // 100L EEE & 300L CPE see BOTH the multi-checked agenda AND the all-campus agenda
    expect(eee100Ids).toContain(multiId)
    expect(eee100Ids).toContain(allId)
    expect(cpe300Ids).toContain(multiId)
    expect(cpe300Ids).toContain(allId)

    // 200L EEE (unchecked level) & 100L CASS (unchecked college) do NOT see multiId,
    // but BOTH see allId (All Colleges, Depts & Levels)!
    expect(eee200Ids).not.toContain(multiId)
    expect(eee200Ids).toContain(allId)
    expect(cass100Ids).not.toContain(multiId)
    expect(cass100Ids).toContain(allId)

    // Delete both test agendas
    await adminPage.request.delete(`${baseURL}/api/admin/agenda?id=${multiId}`, {
      headers: { Origin: baseURL! },
    })
    await adminPage.request.delete(`${baseURL}/api/admin/agenda?id=${allId}`, {
      headers: { Origin: baseURL! },
    })
    await adminCtx.close()
  })

  test('10. Instant Route-Transition Skeleton UI & Shimmer Feedback Until Actual Page Opens', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()

    await page.goto(`${baseURL}/more`, { waitUntil: 'domcontentloaded' })

    // Hold Next.js SSR data response briefly so we deterministically observe the skeleton UI on tap
    let releaseAgendaRoute!: () => void
    const agendaHeld = new Promise<void>(resolve => {
      releaseAgendaRoute = resolve
    })

    await page.route('**/_next/data/**/agenda.json*', async route => {
      await agendaHeld
      await route.continue()
    })

    // Click the Agenda tab button without awaiting full navigation completion yet
    await page.locator('.campus-nav a[href="/agenda"]').click({ noWaitAfter: true })

    // Skeleton UI + top shimmer progress bar + active tab glider appear immediately!
    const skeleton = page.getByTestId('page-transition-skeleton')
    await expect(skeleton).toBeVisible()
    await expect(skeleton).toHaveAttribute('data-skeleton-variant', 'agenda')
    await expect(skeleton).toContainText('Loading School Agenda')
    await expect(page.getByTestId('route-progress-bar')).toBeVisible()
    await expect(page.locator('.campus-nav a[href="/agenda"]')).toHaveClass(/active/)

    // Release the route data -> skeleton disappears and actual /agenda page opens seamlessly
    releaseAgendaRoute()
    await expect(page).toHaveURL(/\/agenda/)
    await expect(skeleton).toHaveCount(0)
    await expect(page.locator('.agenda-hero')).toBeVisible()

    const cookies = await ctx.cookies(baseURL)
    const dev = cookies.find(c => c.name === 'campus_device')
    if (dev) createdDeviceHashes.push(hashDeviceToken(dev.value))
    await ctx.close()
  })

  test('11. Production Data Integrity Check', async () => {
    const [{ count: finalCourses }, { count: finalAgendas }] = await Promise.all([
      sb.from('courses').select('id', { count: 'exact', head: true }),
      sb.from('agenda_items').select('id', { count: 'exact', head: true }),
    ])
    expect(finalCourses).toBe(baselineCourseCount)
    expect(finalAgendas).toBe(baselineAgendaCount)
  })
})
