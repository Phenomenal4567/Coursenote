export interface AcademicRecord { id: string; name: string }

export interface AcademicProfile {
  university_id: string
  college_id: string
  department_id: string
  programme_id: string
  level: string
}

export interface AcademicCatalogue {
  universities: AcademicRecord[]
  colleges: (AcademicRecord & { university_id: string })[]
  departments: (AcademicRecord & { college_id: string })[]
  programmes: (AcademicRecord & { department_id: string })[]
  levels: { programme_id: string; level: string }[]
}

export interface AcademicResponse extends AcademicCatalogue {
  profile: AcademicProfile | null
}

export const blankProfile: AcademicProfile = {
  university_id: '', college_id: '', department_id: '', programme_id: '', level: '',
}

export function readProfile(value: unknown): AcademicProfile | null {
  if (!value || typeof value !== 'object') return null
  const result = { ...blankProfile }
  for (const field of Object.keys(result) as (keyof AcademicProfile)[]) {
    const item = (value as Record<string, unknown>)[field]
    if (typeof item !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(item)) return null
    result[field] = item
  }
  return result
}

export function validSelection(data: AcademicCatalogue, profile: AcademicProfile) {
  return data.universities.some(row => row.id === profile.university_id)
    && data.colleges.some(row => row.id === profile.college_id && row.university_id === profile.university_id)
    && data.departments.some(row => row.id === profile.department_id && row.college_id === profile.college_id)
    && data.programmes.some(row => row.id === profile.programme_id && row.department_id === profile.department_id)
    && data.levels.some(row => row.programme_id === profile.programme_id && row.level === profile.level)
}

export function describeProfile(catalogue: AcademicCatalogue, profile: AcademicProfile) {
  return {
    university: catalogue.universities.find(item => item.id === profile.university_id)?.name || '',
    college: catalogue.colleges.find(item => item.id === profile.college_id)?.name || '',
    department: catalogue.departments.find(item => item.id === profile.department_id)?.name || '',
    programme: catalogue.programmes.find(item => item.id === profile.programme_id)?.name || '',
    level: profile.level,
  }
}
