export interface AcademicRecord {
  id: string
  name: string
}

export interface UniversityRecord extends AcademicRecord {
  short_name?: string
  active?: boolean
}

export interface CollegeRecord extends AcademicRecord {
  university_id: string
  code?: string
}

export interface DepartmentRecord extends AcademicRecord {
  college_id: string
}

export interface ProgrammeRecord extends AcademicRecord {
  department_id: string
  degree?: string
}

export interface ProgrammeLevelRecord {
  programme_id: string
  level: string
}

export interface SemesterRecord {
  university_id: string
  code: string
  name: string
  sort_order: number
}

export interface AcademicCourseRecord {
  id: string
  university_id: string
  college_id: string | null
  department_id: string | null
  programme_id: string | null
  level: string
  semester_code: string
  code: string
  title: string
}

export interface AcademicProfile {
  university_id: string
  college_id: string
  department_id: string
  programme_id: string
  level: string
}

export interface AcademicCatalogue {
  universities: UniversityRecord[]
  colleges: CollegeRecord[]
  departments: DepartmentRecord[]
  programmes: ProgrammeRecord[]
  levels: ProgrammeLevelRecord[]
  semesters: SemesterRecord[]
  courses: AcademicCourseRecord[]
}

export interface AcademicResponse extends AcademicCatalogue {
  profile: AcademicProfile | null
  source?: 'database' | 'seed-fallback'
}

export const blankProfile: AcademicProfile = {
  university_id: '',
  college_id: '',
  department_id: '',
  programme_id: '',
  level: '',
}

export function slugifyAcademicKey(prefix: string, name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${prefix}-${slug}`.slice(0, 140)
}

export function readProfile(value: unknown): AcademicProfile | null {
  if (!value || typeof value !== 'object') return null
  const result = { ...blankProfile }
  for (const field of Object.keys(result) as (keyof AcademicProfile)[]) {
    const item = (value as Record<string, unknown>)[field]
    if (typeof item !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(item)) return null
    result[field] = item
  }
  if (!/^[1-9]00$/.test(result.level)) return null
  return result
}

export function validSelection(data: Pick<AcademicCatalogue, 'universities' | 'colleges' | 'departments' | 'programmes' | 'levels'>, profile: AcademicProfile): boolean {
  return (
    data.universities.some(row => row.id === profile.university_id && row.active !== false) &&
    data.colleges.some(row => row.id === profile.college_id && row.university_id === profile.university_id) &&
    data.departments.some(row => row.id === profile.department_id && row.college_id === profile.college_id) &&
    data.programmes.some(row => row.id === profile.programme_id && row.department_id === profile.department_id) &&
    data.levels.some(row => row.programme_id === profile.programme_id && row.level === profile.level)
  )
}

export function resolveDefaultUniversity(catalogue: Pick<AcademicCatalogue, 'universities'>): string {
  const active = catalogue.universities.filter(u => u.active !== false)
  if (active.length === 1) return active[0].id
  const lasustech = active.find(u => u.id === 'lasustech')
  return lasustech?.id || ''
}

export function describeProfile(
  catalogue: Pick<AcademicCatalogue, 'universities' | 'colleges' | 'departments' | 'programmes'>,
  profile: AcademicProfile | null
) {
  if (!profile) {
    return { university: '', universityShort: '', college: '', collegeCode: '', department: '', programme: '', degree: '', level: '' }
  }
  const uni = catalogue.universities.find(item => item.id === profile.university_id)
  const col = catalogue.colleges.find(item => item.id === profile.college_id)
  const dept = catalogue.departments.find(item => item.id === profile.department_id)
  const prog = catalogue.programmes.find(item => item.id === profile.programme_id)
  return {
    university: uni?.name || '',
    universityShort: uni?.short_name || uni?.name || '',
    college: col?.name || '',
    collegeCode: col?.code || '',
    department: dept?.name || '',
    programme: prog?.name || '',
    degree: prog?.degree || '',
    level: profile.level,
  }
}

// ─── OFFICIAL VERIFIED LASUSTECH SEED CATALOGUE (FALLBACK BEFORE DB MIGRATION) ─

const SEED_ROWS: readonly [college: string, department: string, programme: string, degree: string, maxLevel: number][] = [
  // College of Agriculture (COA) — 100L–500L
  ['coa', 'Agricultural Economics and Farm Management', 'Agricultural Economics and Farm Management', 'B.Agric.', 500],
  ['coa', 'Agricultural Extension and Rural Development', 'Agricultural Extension and Rural Development', 'B.Agric.', 500],
  ['coa', 'Animal Production', 'Animal Production', 'B.Agric.', 500],
  ['coa', 'Crop Protection', 'Crop Science', 'B.Agric.', 500],
  ['coa', 'Fisheries and Aquaculture', 'Aquaculture and Fisheries Management', 'B.Sc.', 500],
  ['coa', 'Horticulture and Landscape Management', 'Horticulture and Landscape Management', 'B.Agric.', 500],

  // College of Applied Social Sciences (CASS) — 100L–400L
  ['cass', 'Accounting', 'Accounting', 'B.Sc.', 400],
  ['cass', 'Banking and Finance', 'Banking and Finance', 'B.Sc.', 400],
  ['cass', 'Broadcasting', 'Broadcasting', 'B.Sc.', 400],
  ['cass', 'Business Administration', 'Business Administration', 'B.Sc.', 400],
  ['cass', 'Economics', 'Economics', 'B.Sc.', 400],
  ['cass', 'Hospitality and Tourism Management', 'Hospitality and Tourism Management', 'B.Sc.', 400],
  ['cass', 'Insurance and Actuarial Science', 'Actuarial Science', 'B.Sc.', 400],
  ['cass', 'Insurance and Actuarial Science', 'Insurance', 'B.Sc.', 400],
  ['cass', 'Journalism', 'Journalism and Media Studies', 'B.Sc.', 400],
  ['cass', 'Marketing', 'Marketing', 'B.Sc.', 400],
  ['cass', 'Mass Communication', 'Mass Communication', 'B.Sc.', 400],
  ['cass', 'Office and Information Management', 'Office and Information Technology', 'B.Sc.', 400],
  ['cass', 'Public Relations', 'Public Relations', 'B.Sc.', 400],

  // College of Basic Sciences (COBAS) — 100L–400L
  ['cobas', 'Biochemistry', 'Biochemistry', 'B.Sc.', 400],
  ['cobas', 'Botany', 'Botany', 'B.Sc.', 400],
  ['cobas', 'Chemistry', 'Chemistry', 'B.Sc.', 400],
  ['cobas', 'Computer Science', 'Computer Science', 'B.Sc.', 400],
  ['cobas', 'Cybersecurity', 'Cyber Security', 'B.Sc.', 400],
  ['cobas', 'Industrial Chemistry', 'Industrial Chemistry', 'B.Sc.', 400],
  ['cobas', 'Industrial Mathematics', 'Industrial Mathematics', 'B.Sc.', 400],
  ['cobas', 'Mathematics', 'Mathematics', 'B.Sc.', 400],
  ['cobas', 'Microbiology', 'Microbiology', 'B.Sc.', 400],
  ['cobas', 'Physics with Electronics', 'Physics with Electronics', 'B.Sc.', 400],
  ['cobas', 'Software Engineering', 'Software Engineering', 'B.Sc.', 400],
  ['cobas', 'Statistics', 'Statistics', 'B.Sc.', 400],
  ['cobas', 'Zoology', 'Zoology', 'B.Sc.', 400],

  // College of Engineering and Technology (COET) — 100L–500L
  ['coet', 'Agricultural and Biosystems Engineering', 'Agricultural and Biosystems Engineering', 'B.Eng.', 500],
  ['coet', 'Chemical Engineering', 'Chemical Engineering', 'B.Eng.', 500],
  ['coet', 'Civil and Construction Engineering', 'Civil and Construction Engineering', 'B.Eng.', 500],
  ['coet', 'Computer Engineering', 'Computer Engineering', 'B.Eng.', 500],
  ['coet', 'Electrical and Electronics Engineering', 'Electrical and Electronics Engineering', 'B.Eng.', 500],
  ['coet', 'Food Science and Technology', 'Food Science and Technology', 'B.Tech.', 500],
  ['coet', 'Mechanical Engineering', 'Mechanical Engineering', 'B.Eng.', 500],
  ['coet', 'Mechatronics Engineering', 'Mechatronics Engineering', 'B.Eng.', 500],

  // College of Environmental Design and Technology (COEDT)
  ['coedt', 'Architecture', 'Architecture', 'B.Sc.', 400],
  ['coedt', 'Art and Industrial Design', 'Fine and Applied Arts', 'B.Sc.', 400],
  ['coedt', 'Building Technology', 'Building Technology', 'B.Sc.', 500],
  ['coedt', 'Estate Management and Valuation', 'Estate Management and Valuation', 'B.Sc.', 500],
  ['coedt', 'Quantity Surveying', 'Quantity Surveying', 'B.Sc.', 500],
  ['coedt', 'Urban and Regional Planning', 'Urban and Regional Planning', 'B.Sc.', 500],
]

function buildSeedCatalogue(): AcademicCatalogue {
  const universities: UniversityRecord[] = [
    { id: 'lasustech', name: 'Lagos State University of Science and Technology', short_name: 'LASUSTECH', active: true },
  ]
  const colleges: CollegeRecord[] = [
    { id: 'lasustech-coa', university_id: 'lasustech', name: 'College of Agriculture', code: 'COA' },
    { id: 'lasustech-cass', university_id: 'lasustech', name: 'College of Applied Social Sciences', code: 'CASS' },
    { id: 'lasustech-cobas', university_id: 'lasustech', name: 'College of Basic Sciences', code: 'COBAS' },
    { id: 'lasustech-coet', university_id: 'lasustech', name: 'College of Engineering and Technology', code: 'COET' },
    { id: 'lasustech-coedt', university_id: 'lasustech', name: 'College of Environmental Design and Technology', code: 'COEDT' },
  ]
  const deptMap = new Map<string, DepartmentRecord>()
  const programmes: ProgrammeRecord[] = []
  const levels: ProgrammeLevelRecord[] = []

  for (const [colSlug, deptName, progName, degree, maxLevel] of SEED_ROWS) {
    const collegeId = `lasustech-${colSlug}`
    const deptId = slugifyAcademicKey(collegeId, deptName)
    const progId = slugifyAcademicKey(collegeId, progName)
    if (!deptMap.has(deptId)) {
      deptMap.set(deptId, { id: deptId, college_id: collegeId, name: deptName })
    }
    programmes.push({ id: progId, department_id: deptId, name: progName, degree })
    for (let lv = 100; lv <= maxLevel; lv += 100) {
      levels.push({ programme_id: progId, level: String(lv) })
    }
  }

  const semesters: SemesterRecord[] = [
    { university_id: 'lasustech', code: '1st', name: 'First Semester', sort_order: 1 },
    { university_id: 'lasustech', code: '2nd', name: 'Second Semester', sort_order: 2 },
  ]

  const courses: AcademicCourseRecord[] = [
    { id: 'seed-gst-112', university_id: 'lasustech', college_id: null, department_id: null, programme_id: null, level: '100', semester_code: '2nd', code: 'GST 112', title: 'Nigerian People and Culture' },
    { id: 'seed-chm-102', university_id: 'lasustech', college_id: 'lasustech-cobas', department_id: null, programme_id: null, level: '100', semester_code: '2nd', code: 'CHM 102', title: 'General Chemistry II' },
    { id: 'seed-mth-102', university_id: 'lasustech', college_id: 'lasustech-cobas', department_id: null, programme_id: null, level: '100', semester_code: '2nd', code: 'MTH 102', title: 'Elementary Mathematics II (Calculus)' },
    { id: 'seed-phy-102', university_id: 'lasustech', college_id: 'lasustech-cobas', department_id: null, programme_id: null, level: '100', semester_code: '2nd', code: 'PHY 102', title: 'General Physics II' },
    { id: 'seed-phy-104', university_id: 'lasustech', college_id: 'lasustech-cobas', department_id: null, programme_id: null, level: '100', semester_code: '2nd', code: 'PHY 104', title: 'General Physics IV (Vibration, Waves & Optics)' },
    { id: 'seed-sta-112', university_id: 'lasustech', college_id: 'lasustech-cobas', department_id: null, programme_id: null, level: '100', semester_code: '2nd', code: 'STA 112', title: 'Probability I' },
    { id: 'seed-get-205', university_id: 'lasustech', college_id: 'lasustech-coet', department_id: null, programme_id: null, level: '200', semester_code: '1st', code: 'GET 205', title: 'Applied Electricity / General Engineering' },
  ]

  return {
    universities,
    colleges,
    departments: Array.from(deptMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    programmes: programmes.sort((a, b) => a.name.localeCompare(b.name)),
    levels,
    semesters,
    courses,
  }
}

export const LASUSTECH_SEED_CATALOGUE: AcademicCatalogue = buildSeedCatalogue()
