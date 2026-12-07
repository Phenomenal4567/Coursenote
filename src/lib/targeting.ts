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

export const MAX_AUDIENCE_GROUPS = 200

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
    if (audiencesInput.length > MAX_AUDIENCE_GROUPS) {
      throw new Error(`Choose up to ${MAX_AUDIENCE_GROUPS} academic audience combinations.`)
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

export interface MatrixCatalogueLike {
  universities?: Array<{ id: string; name: string; short_name?: string }>
  colleges?: Array<{ id: string; name: string; code?: string; university_id?: string }>
  departments?: Array<{ id: string; name: string; college_id?: string }>
  programmes?: Array<{ id: string; name: string; department_id?: string }>
}

export interface AudienceMatrixState {
  universityId: string
  collegeIds: string[]
  departmentIds: string[]
  levels: string[]
}

/**
 * Compiles multi-checked Colleges, Departments, and Levels into an array of `AudienceGroup`s.
 * - If no colleges & no departments are checked: targets all colleges in `universityId`.
 * - If colleges are checked: for each checked college, targets its checked departments (if any belong to it),
 *   otherwise targets the entire checked college.
 * - Multiplies unit targets across checked `levels` (or omits `level` if all levels are included).
 */
export function buildAudiencesFromMatrix(
  matrix: AudienceMatrixState,
  catalogue?: MatrixCatalogueLike | null
): AudienceGroup[] {
  const uni = matrix.universityId || catalogue?.universities?.[0]?.id || 'lasustech'
  const deptToCollege = new Map<string, string>()
  for (const d of catalogue?.departments || []) {
    if (d.id && d.college_id) deptToCollege.set(d.id, d.college_id)
  }

  const uniqueColleges = [...new Set(matrix.collegeIds.filter(Boolean))]
  const uniqueDepts = [...new Set(matrix.departmentIds.filter(Boolean))]
  const uniqueLevels = [...new Set(matrix.levels.filter(Boolean))].sort((a, b) => Number(a) - Number(b))

  const units: AudienceGroup[] = []

  if (uniqueColleges.length === 0 && uniqueDepts.length === 0) {
    units.push({ university_id: uni })
  } else if (uniqueColleges.length > 0) {
    for (const cId of uniqueColleges) {
      const matchingDepts = uniqueDepts.filter(dId => deptToCollege.get(dId) === cId)
      if (matchingDepts.length > 0) {
        for (const dId of matchingDepts) {
          units.push({ university_id: uni, college_id: cId, department_id: dId })
        }
      } else {
        units.push({ university_id: uni, college_id: cId })
      }
    }
    // Include any checked department whose college wasn't in uniqueColleges
    for (const dId of uniqueDepts) {
      const parentCol = deptToCollege.get(dId)
      if (!parentCol || !uniqueColleges.includes(parentCol)) {
        units.push({
          university_id: uni,
          ...(parentCol ? { college_id: parentCol } : {}),
          department_id: dId,
        })
      }
    }
  } else {
    for (const dId of uniqueDepts) {
      const parentCol = deptToCollege.get(dId)
      units.push({
        university_id: uni,
        ...(parentCol ? { college_id: parentCol } : {}),
        department_id: dId,
      })
    }
  }

  if (uniqueLevels.length === 0) {
    return units
  }

  const expanded: AudienceGroup[] = []
  for (const unit of units) {
    for (const lvl of uniqueLevels) {
      expanded.push({ ...unit, level: lvl })
    }
  }
  return expanded
}

function canonicalGroupKey(g: AudienceGroup): string {
  return AUDIENCE_FIELDS.map(f => `${f}=${g[f] || ''}`).join('|')
}

/**
 * Attempts to reverse-parse an `AudienceGroup[]` array into `{ universityId, collegeIds, departmentIds, levels }`.
 * Returns `null` if the groups represent an asymmetric custom rule (e.g. 100L COET + 400L CASS).
 */
export function parseMatrixFromAudiences(
  groups: AudienceGroup[] | null | undefined,
  catalogue?: MatrixCatalogueLike | null
): AudienceMatrixState | null {
  const normalized = normalizeAudienceGroups(groups)
  if (normalized.length === 0) return null
  if (normalized.some(g => Boolean(g.programme_id))) return null

  const unis = [...new Set(normalized.map(g => g.university_id).filter(Boolean))] as string[]
  if (unis.length > 1) return null
  const universityId = unis[0] || catalogue?.universities?.[0]?.id || 'lasustech'

  const collegeIds = [...new Set(normalized.map(g => g.college_id).filter(Boolean))] as string[]
  const departmentIds = [...new Set(normalized.map(g => g.department_id).filter(Boolean))] as string[]
  const levels = (
    [...new Set(normalized.map(g => g.level).filter(Boolean))] as string[]
  ).sort((a, b) => Number(a) - Number(b))

  // If some rows specify a level and others don't, it's asymmetric
  const hasLevelCount = normalized.filter(g => Boolean(g.level)).length
  if (hasLevelCount > 0 && hasLevelCount !== normalized.length) return null

  const candidate: AudienceMatrixState = {
    universityId,
    collegeIds,
    departmentIds,
    levels,
  }

  const rebuilt = buildAudiencesFromMatrix(candidate, catalogue)
  const expectedSet = new Set(normalized.map(canonicalGroupKey))
  const rebuiltSet = new Set(rebuilt.map(canonicalGroupKey))
  if (expectedSet.size !== rebuiltSet.size) return null
  for (const k of expectedSet) {
    if (!rebuiltSet.has(k)) return null
  }
  return candidate
}

/**
 * Formats audience groups into concise, human-readable badges for students and admins,
 * automatically collapsing multi-checked levels, departments, and colleges.
 */
export function describeAudienceGroups(
  groups: AudienceGroup[] | null | undefined,
  catalogue?: Pick<AcademicCatalogue, 'universities' | 'colleges' | 'departments' | 'programmes'> | null
): string {
  const normalized = normalizeAudienceGroups(groups)
  if (normalized.length === 0) return 'All universities'

  // Step 1: Collapse levels for identical (university, college, department, programme) units
  const unitMap = new Map<
    string,
    {
      uni: string
      col: string
      dept: string
      prog: string
      allLevels: boolean
      levels: Set<string>
    }
  >()

  for (const g of normalized) {
    const key = `${g.university_id || ''}|${g.college_id || ''}|${g.department_id || ''}|${g.programme_id || ''}`
    let entry = unitMap.get(key)
    if (!entry) {
      entry = {
        uni: g.university_id || '',
        col: g.college_id || '',
        dept: g.department_id || '',
        prog: g.programme_id || '',
        allLevels: false,
        levels: new Set<string>(),
      }
      unitMap.set(key, entry)
    }
    if (!g.level) entry.allLevels = true
    else entry.levels.add(g.level)
  }

  // Step 2: Collapse multiple departments in the same (uni, col) sharing the exact same levels
  const deptCollapsedMap = new Map<
    string,
    {
      uni: string
      col: string
      depts: string[]
      prog: string
      levelsLabel: string
    }
  >()

  for (const u of unitMap.values()) {
    const sortedLvls = u.allLevels
      ? []
      : [...u.levels].sort((a, b) => Number(a) - Number(b)).map(l => `${l}L`)
    const levelsLabel = sortedLvls.join(', ')

    if (u.dept && !u.prog) {
      const collapseKey = `dept|${u.uni}|${u.col}|${levelsLabel}`
      const existing = deptCollapsedMap.get(collapseKey)
      if (existing) {
        existing.depts.push(u.dept)
        continue
      }
      deptCollapsedMap.set(collapseKey, {
        uni: u.uni,
        col: u.col,
        depts: [u.dept],
        prog: '',
        levelsLabel,
      })
    } else {
      const uniqueKey = `single|${u.uni}|${u.col}|${u.dept}|${u.prog}|${levelsLabel}`
      deptCollapsedMap.set(uniqueKey, {
        uni: u.uni,
        col: u.col,
        depts: u.dept ? [u.dept] : [],
        prog: u.prog,
        levelsLabel,
      })
    }
  }

  // Step 3: Collapse multiple whole-colleges in the same uni sharing the exact same levels
  const colCollapsedMap = new Map<
    string,
    {
      uni: string
      cols: string[]
      depts: string[]
      prog: string
      levelsLabel: string
    }
  >()

  for (const item of deptCollapsedMap.values()) {
    if (item.col && item.depts.length === 0 && !item.prog) {
      const collapseKey = `col|${item.uni}|${item.levelsLabel}`
      const existing = colCollapsedMap.get(collapseKey)
      if (existing) {
        existing.cols.push(item.col)
        continue
      }
      colCollapsedMap.set(collapseKey, {
        uni: item.uni,
        cols: [item.col],
        depts: [],
        prog: '',
        levelsLabel: item.levelsLabel,
      })
    } else {
      const uniqueKey = `item|${item.uni}|${item.col}|${item.depts.join(',')}|${item.prog}|${item.levelsLabel}`
      colCollapsedMap.set(uniqueKey, {
        uni: item.uni,
        cols: item.col ? [item.col] : [],
        depts: item.depts,
        prog: item.prog,
        levelsLabel: item.levelsLabel,
      })
    }
  }

  return [...colCollapsedMap.values()]
    .map(item => {
      const parts: string[] = []
      if (item.uni) {
        const u = catalogue?.universities.find(x => x.id === item.uni)
        parts.push(u?.short_name || u?.name || item.uni.toUpperCase())
      }
      if (item.cols.length > 0) {
        const colNames = item.cols.map(cId => {
          const c = catalogue?.colleges.find(x => x.id === cId)
          return c?.code || c?.name || cId
        })
        parts.push(colNames.join(', '))
      } else if (item.uni && item.depts.length === 0 && !item.prog && item.levelsLabel) {
        parts.push('All Colleges')
      }
      if (item.depts.length > 0) {
        const deptNames = item.depts.map(dId => {
          const d = catalogue?.departments.find(x => x.id === dId)
          return d?.name || dId
        })
        if (deptNames.length <= 3) {
          parts.push(deptNames.join(', '))
        } else {
          parts.push(`${deptNames.slice(0, 2).join(', ')} +${deptNames.length - 2} more depts`)
        }
      }
      if (item.prog) {
        const p = catalogue?.programmes.find(x => x.id === item.prog)
        const dName =
          item.depts.length === 1
            ? catalogue?.departments.find(x => x.id === item.depts[0])?.name
            : undefined
        if (p && (!dName || p.name !== dName)) {
          parts.push(p.name)
        }
      }
      if (item.levelsLabel) {
        parts.push(item.levelsLabel)
      }
      return parts.join(' · ') || 'All universities'
    })
    .join(' + ')
}
