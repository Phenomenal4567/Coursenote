import { createHash, randomBytes } from 'crypto'
import type { ServerResponse } from 'http'
import {
  LASUSTECH_SEED_CATALOGUE,
  readProfile,
  validSelection,
  type AcademicCatalogue,
  type AcademicProfile,
} from './academics'
import { campusDevice, readProfileCookie, setProfileCookie } from './campus-session'
import { RequestError, database, expectValue } from './campus-api'
import { supabaseAdmin } from './supabase'

const MISSING_TABLE_CODES = new Set(['PGRST205', '42P01'])

type CachedCatalogueEntry = {
  expiresAt: number
  value: { catalogue: AcademicCatalogue; source: 'database' | 'seed-fallback' }
}

const catalogueCache = new Map<'active' | 'all', CachedCatalogueEntry>()
const CATALOGUE_CACHE_TTL_MS = 60_000

export function invalidateAcademicCatalogueCache() {
  catalogueCache.clear()
}

export function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const code = (err as { code?: string }).code
  return Boolean(code && MISSING_TABLE_CODES.has(code))
}

export async function loadAcademicCatalogue(options?: {
  includeInactiveUniversities?: boolean
}): Promise<{ catalogue: AcademicCatalogue; source: 'database' | 'seed-fallback' }> {
  const cacheKey = options?.includeInactiveUniversities ? 'all' : 'active'
  const cached = catalogueCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value
  }
  const db = supabaseAdmin()
  const uniCheck = await db.from('campus_universities').select('*').order('name')
  if (uniCheck.error) {
    if (isMissingRelationError(uniCheck.error)) {
      const universities = options?.includeInactiveUniversities
        ? LASUSTECH_SEED_CATALOGUE.universities
        : LASUSTECH_SEED_CATALOGUE.universities.filter(u => u.active !== false)
      return {
        catalogue: { ...LASUSTECH_SEED_CATALOGUE, universities },
        source: 'seed-fallback',
      }
    }
    throw new RequestError(503, 'Academic catalogue is temporarily unavailable.')
  }

  const [colleges, departments, programmes, levels, semestersRes, coursesRes] = await Promise.all([
    db.from('campus_colleges').select('*').order('name'),
    db.from('campus_departments').select('*').order('name'),
    db.from('campus_programmes').select('*').order('name'),
    db.from('campus_programme_levels').select('programme_id,level').order('level'),
    db.from('campus_semesters').select('*').order('sort_order'),
    db.from('campus_academic_courses').select('*').order('code'),
  ])

  const rawUnis = (uniCheck.data || []).map((u: Record<string, unknown>) => ({
    id: String(u.id),
    name: String(u.name),
    short_name: typeof u.short_name === 'string' && u.short_name ? u.short_name : String(u.id).toUpperCase(),
    active: u.active !== false,
  }))

  const universities = options?.includeInactiveUniversities
    ? rawUnis
    : rawUnis.filter(u => u.active !== false)

  const catalogue: AcademicCatalogue = {
    universities,
    colleges: (database(colleges) || []).map((c: Record<string, unknown>) => ({
      id: String(c.id),
      university_id: String(c.university_id),
      name: String(c.name),
      code: typeof c.code === 'string' ? c.code : '',
    })),
    departments: (database(departments) || []).map((d: Record<string, unknown>) => ({
      id: String(d.id),
      college_id: String(d.college_id),
      name: String(d.name),
    })),
    programmes: (database(programmes) || []).map((p: Record<string, unknown>) => ({
      id: String(p.id),
      department_id: String(p.department_id),
      name: String(p.name),
      degree: typeof p.degree === 'string' && p.degree ? p.degree : 'B.Sc.',
    })),
    levels: (database(levels) || []).map((l: Record<string, unknown>) => ({
      programme_id: String(l.programme_id),
      level: String(l.level),
    })),
    semesters: isMissingRelationError(semestersRes.error)
      ? LASUSTECH_SEED_CATALOGUE.semesters
      : (database(semestersRes) || []).map((s: Record<string, unknown>) => ({
          university_id: String(s.university_id),
          code: String(s.code),
          name: String(s.name),
          sort_order: Number(s.sort_order ?? 1),
        })),
    courses: isMissingRelationError(coursesRes.error)
      ? LASUSTECH_SEED_CATALOGUE.courses
      : (database(coursesRes) || []).map((c: Record<string, unknown>) => ({
          id: String(c.id),
          university_id: String(c.university_id),
          college_id: c.college_id ? String(c.college_id) : null,
          department_id: c.department_id ? String(c.department_id) : null,
          programme_id: c.programme_id ? String(c.programme_id) : null,
          level: String(c.level),
          semester_code: String(c.semester_code),
          code: String(c.code),
          title: String(c.title),
        })),
  }

  const result = { catalogue, source: 'database' as const }
  catalogueCache.set(cacheKey, {
    expiresAt: Date.now() + CATALOGUE_CACHE_TTL_MS,
    value: result,
  })
  return result
}

export async function loadStudentProfile(
  req: { cookies: Partial<Record<string, string>> },
  res: ServerResponse,
  catalogue: AcademicCatalogue
): Promise<{ device: string; profile: AcademicProfile | null }> {
  const device = campusDevice(req, res)
  const db = supabaseAdmin()
  const dbRes = await db
    .from('campus_profiles')
    .select('university_id,college_id,department_id,programme_id,level')
    .eq('id', device)
    .maybeSingle()

  if (!dbRes.error && dbRes.data) {
    const parsed = readProfile(dbRes.data)
    if (parsed && validSelection(catalogue, parsed)) {
      if (!readProfileCookie(req)) setProfileCookie(res, parsed)
      return { device, profile: parsed }
    }
  } else if (dbRes.error && !isMissingRelationError(dbRes.error)) {
    throw new RequestError(503, 'Could not load saved academic preferences.')
  }

  const cookieProfile = readProfileCookie(req)
  if (cookieProfile && validSelection(catalogue, cookieProfile)) {
    if (!dbRes.error) {
      // Restore server row seamlessly if cookie survived
      await db.from('campus_profiles').upsert({
        id: device,
        ...cookieProfile,
        updated_at: new Date().toISOString(),
      })
    }
    return { device, profile: cookieProfile }
  }

  return { device, profile: null }
}

/**
 * Resolves the anonymous device hash and seamlessly restores its `campus_profiles` row
 * if a valid signed `campus_pref` cookie survived a device-row reset or cookie rotation.
 */
export async function resolveStudentDevice(
  req: { cookies: Partial<Record<string, string>> },
  res: ServerResponse
): Promise<string> {
  const device = campusDevice(req, res)
  const cookieProfile = readProfileCookie(req)
  if (!cookieProfile) return device

  const db = supabaseAdmin()
  const existing = await db.from('campus_profiles').select('id').eq('id', device).maybeSingle()
  if (!existing.error && !existing.data) {
    const { catalogue } = await loadAcademicCatalogue()
    if (validSelection(catalogue, cookieProfile)) {
      await db.from('campus_profiles').upsert({
        id: device,
        ...cookieProfile,
        updated_at: new Date().toISOString(),
      })
    }
  }
  return device
}

export async function saveStudentProfile(
  req: { cookies: Partial<Record<string, string>> },
  res: ServerResponse,
  profile: AcademicProfile,
  catalogue: AcademicCatalogue
): Promise<AcademicProfile> {
  expectValue(
    validSelection(catalogue, profile),
    'Choose a valid university, college, department, programme and academic level.'
  )
  const device = campusDevice(req, res)
  const db = supabaseAdmin()

  const result = await db.from('campus_profiles').upsert({
    id: device,
    ...profile,
    updated_at: new Date().toISOString(),
  })

  if (result.error && !isMissingRelationError(result.error)) {
    expectValue(result.error.code !== '23503', 'These academic choices have changed. Reload and select again.')
    throw new RequestError(503, 'Could not save academic preferences.')
  }

  setProfileCookie(res, profile)
  return profile
}

// ─── SECURE SHORT-LIVED CROSS-DEVICE PAIRING CODES ────────────────────────────

const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const PAIRING_TTL_MS = 15 * 60 * 1000

type MemoryPairEntry = {
  profile: AcademicProfile
  expiresAt: number
  redeemed: number
}

// Fallback store used only when `campus_pairing_codes` SQL table has not been migrated yet
const memoryPairStore = new Map<string, MemoryPairEntry>()

function hashPairingCode(normalizedCode: string): string {
  return createHash('sha256').update(`campus-pair:${normalizedCode}`).digest('hex')
}

export function normalizePairingCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const stripped = raw.toUpperCase().replace(/[\s-]+/g, '')
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(stripped)) return null
  return stripped
}

function generateRawPairingCode(): { display: string; normalized: string } {
  const bytes = randomBytes(8)
  let chars = ''
  for (let i = 0; i < 8; i++) {
    chars += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length]
  }
  return {
    normalized: chars,
    display: `${chars.slice(0, 4)}-${chars.slice(4)}`,
  }
}

export async function createDevicePairingCode(
  sourceDevice: string,
  profile: AcademicProfile
): Promise<{ code: string; expiresAt: string }> {
  const { display, normalized } = generateRawPairingCode()
  const codeHash = hashPairingCode(normalized)
  const expiresMs = Date.now() + PAIRING_TTL_MS
  const expiresAt = new Date(expiresMs).toISOString()

  const db = supabaseAdmin()
  const insertRes = await db.from('campus_pairing_codes').insert({
    code_hash: codeHash,
    source_device: sourceDevice,
    ...profile,
    expires_at: expiresAt,
  })

  if (insertRes.error) {
    if (isMissingRelationError(insertRes.error)) {
      if (memoryPairStore.size > 2000) {
        const now = Date.now()
        memoryPairStore.forEach((v, k) => {
          if (v.expiresAt <= now) memoryPairStore.delete(k)
        })
      }
      memoryPairStore.set(codeHash, { profile, expiresAt: expiresMs, redeemed: 0 })
      return { code: display, expiresAt }
    }
    throw new RequestError(503, 'Could not generate a transfer code right now.')
  }

  return { code: display, expiresAt }
}

export async function redeemDevicePairingCode(
  rawCode: unknown,
  catalogue: AcademicCatalogue
): Promise<AcademicProfile> {
  const normalized = normalizePairingCode(rawCode)
  expectValue(normalized, 'Enter a valid 8-character transfer code (for example, ABCD-2345).')
  const codeHash = hashPairingCode(normalized)
  const db = supabaseAdmin()

  const rowRes = await db
    .from('campus_pairing_codes')
    .select('university_id,college_id,department_id,programme_id,level,expires_at,redeemed_count')
    .eq('code_hash', codeHash)
    .maybeSingle()

  if (rowRes.error) {
    if (isMissingRelationError(rowRes.error)) {
      const mem = memoryPairStore.get(codeHash)
      expectValue(mem && mem.expiresAt > Date.now() && mem.redeemed < 5, 'Transfer code is invalid or expired.', 404)
      mem.redeemed += 1
      expectValue(validSelection(catalogue, mem.profile), 'These academic choices are no longer active.')
      return mem.profile
    }
    throw new RequestError(503, 'Could not verify transfer code right now.')
  }

  const row = rowRes.data
  expectValue(
    row && Date.parse(String(row.expires_at)) > Date.now() && Number(row.redeemed_count || 0) < 5,
    'Transfer code is invalid or expired.',
    404
  )

  const profile = readProfile(row)
  expectValue(profile && validSelection(catalogue, profile), 'These academic choices are no longer active.')

  await db
    .from('campus_pairing_codes')
    .update({ redeemed_count: Number(row.redeemed_count || 0) + 1 })
    .eq('code_hash', codeHash)

  return profile
}
