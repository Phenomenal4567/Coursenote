import type { AcademicCatalogue, AcademicProfile } from './academics'

export const AUDIENCE_FIELDS = [
  'university_id',
  'college_id',
  'department_id',
  'programme_id',
  'level',
] as const

export type AudienceField = (typeof AUDIENCE_FIELDS)[number]
export type AudienceGroup = Partial<Record<AudienceField, string>>

const SAFE_TOKEN = /^[A-Za-z0-9_-]{1,160}$/

/**
 * Validates and normalizes a single audience group object.
 * Empty object `{}` represents "All universities" (platform-wide).
 */
export function normalizeAudienceGroup(input: unknown): AudienceGroup {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const clean: AudienceGroup = {}
  for (const key of AUDIENCE_FIELDS) {
    const raw = (input as Record<string, unknown>)[key]
    if (raw === undefined || raw === null || raw === '') continue
    if (typeof raw !== 'string' || !SAFE_TOKEN.test(raw)) {
      throw new Error(`Invalid audience filter for ${key}.`)
    }
    if (key === 'level' && !/^[1-9]00$/.test(raw)) {
      throw new Error('Invalid academic level in audience filter.')
    }
    clean[key] = raw
  }
  return clean
}

/**
 * Normalizes multi-group targeting (`audiences` array or legacy `audience` object).
 * - `[]` = Platform-wide (all universities).
 * - `[{ university_id: "lasustech" }]` = University-wide at LASUSTECH.
 * - Multiple groups = OR across groups, AND across fields inside each group.
 */
export function normalizeAudienceGroups(audiencesInput: unknown, legacyAudienceInput?: unknown): AudienceGroup[] {
  if (Array.isArray(audiencesInput)) {
    if (audiencesInput.length > 12) {
      throw new Error('Choose up to twelve academic audience groups.')
    }
    return audiencesInput
      .map(item => normalizeAudienceGroup(item))
      .filter(group => Object.keys(group).length > 0)
  }
  if (audiencesInput && typeof audiencesInput === 'object') {
    const single = normalizeAudienceGroup(audiencesInput)
    return Object.keys(single).length > 0 ? [single] : []
  }
  if (legacyAudienceInput && typeof legacyAudienceInput === 'object') {
    const single = normalizeAudienceGroup(legacyAudienceInput)
    return Object.keys(single).length > 0 ? [single] : []
  }
  return []
}

/**
 * Checks whether a student's profile satisfies a single audience group.
 * Every specified field in `group` must match `profile`.
 */
export function matchesAudienceGroup(group: AudienceGroup, profile: Partial<AcademicProfile> | null): boolean {
  const entries = Object.entries(group).filter(([, v]) => Boolean(v)) as [AudienceField, string][]
  if (entries.length === 0) return true
  if (!profile) return false
  return entries.every(([field, expected]) => profile[field] === expected)
}

/**
 * Checks whether a student's profile matches a multi-group audience list.
 * Empty `groups` (`[]`) = platform-wide (visible to everyone, even before onboarding).
 */
export function matchesAudiences(groups: AudienceGroup[] | null | undefined, profile: Partial<AcademicProfile> | null): boolean {
  if (!groups || groups.length === 0) return true
  return groups.some(group => matchesAudienceGroup(group, profile))
}

export interface TargetableCourse {
  level: string
  audience?: AudienceGroup | null
  audiences?: AudienceGroup[] | null
}

/**
 * Evaluates whether a course material belongs to a student's personalized academic feed
 * vs. general institution browsing.
 *
 * Rules:
 * - In `browseAll` mode (student temporarily exploring other departments/levels):
 *   restricts only to the active university (or platform-wide `[]`) so institution isolation holds,
 *   then applies any explicit browse filters (`college_id`, `department_id`, `level`).
 * - In personalized (`my-group`) mode with a saved `profile`:
 *   1. Content audience groups (`audiences` / `audience`, defaulting to `[{ university_id: 'lasustech' }]`)
 *      must match `profile` (supporting platform-wide, university-wide, college, department, programme, and multi-group rules).
 *   2. Course `level` matches `profile.level` (unless an explicit level override filter is chosen).
 */
export function matchesCourseMaterial(
  course: TargetableCourse,
  profile: AcademicProfile | null,
  options?: {
    browseAll?: boolean
    browseFilter?: Partial<AcademicProfile>
  }
): boolean {
  const effectiveGroups = normalizeAudienceGroups(
    course.audiences,
    course.audience ?? { university_id: 'lasustech' }
  )

  if (options?.browseAll || !profile) {
    const activeUni = options?.browseFilter?.university_id || profile?.university_id || 'lasustech'
    const inInstitution =
      effectiveGroups.length === 0 ||
      effectiveGroups.some(g => !g.university_id || g.university_id === activeUni)
    if (!inInstitution) return false

    const bf = options?.browseFilter
    if (!bf) return true
    if (bf.level && course.level !== bf.level) return false

    // When browsing a specific college/department/programme, match either general university items or items targeting that unit
    if (bf.college_id || bf.department_id || bf.programme_id) {
      return (
        effectiveGroups.length === 0 ||
        effectiveGroups.some(g => {
          if (g.university_id && g.university_id !== activeUni) return false
          if (bf.college_id && g.college_id && g.college_id !== bf.college_id) return false
          if (bf.department_id && g.department_id && g.department_id !== bf.department_id) return false
          if (bf.programme_id && g.programme_id && g.programme_id !== bf.programme_id) return false
          return true
        })
      )
    }
    return true
  }

  if (!matchesAudiences(effectiveGroups, profile)) return false
  const targetLevel = options?.browseFilter?.level ?? profile.level
  if (targetLevel && course.level !== targetLevel) return false
  return true
}

/**
 * Formats audience groups into concise, human-readable badges for students and admins.
 */
export function describeAudienceGroups(
  groups: AudienceGroup[] | null | undefined,
  catalogue?: Pick<AcademicCatalogue, 'universities' | 'colleges' | 'departments' | 'programmes'> | null
): string {
  const normalized = normalizeAudienceGroups(groups)
  if (normalized.length === 0) return 'All universities'
  return normalized
    .map(g => {
      const parts: string[] = []
      if (g.university_id) {
        const u = catalogue?.universities.find(x => x.id === g.university_id)
        parts.push(u?.short_name || u?.name || g.university_id.toUpperCase())
      }
      if (g.college_id) {
        const c = catalogue?.colleges.find(x => x.id === g.college_id)
        parts.push(c?.code || c?.name || g.college_id)
      }
      if (g.department_id) {
        const d = catalogue?.departments.find(x => x.id === g.department_id)
        parts.push(d?.name || g.department_id)
      }
      if (g.programme_id) {
        const p = catalogue?.programmes.find(x => x.id === g.programme_id)
        if (p && (!g.department_id || p.name !== catalogue?.departments.find(x => x.id === g.department_id)?.name)) {
          parts.push(p.name)
        }
      }
      if (g.level) parts.push(`${g.level}L`)
      return parts.join(' · ') || 'All universities'
    })
    .join(' + ')
}
