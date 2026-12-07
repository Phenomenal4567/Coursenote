import { slugifyAcademicKey } from '../../../lib/academics'
import {
  invalidateAcademicCatalogueCache,
  isMissingRelationError,
  loadAcademicCatalogue,
} from '../../../lib/academics-server'
import { RequestError, campusRoute, database, expectValue, field } from '../../../lib/campus-api'
import { normalizeAudienceGroups } from '../../../lib/targeting'
import { supabaseAdmin } from '../../../lib/supabase'

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,143}$/
const LEVEL_PATTERN = /^[1-9]00$/

function cleanKey(explicitId: unknown, prefix: string, name: string): string {
  if (typeof explicitId === 'string' && explicitId.trim()) {
    const trimmed = explicitId.trim().toLowerCase()
    expectValue(ID_PATTERN.test(trimmed), 'Use lowercase letters, numbers, and hyphens for IDs.')
    return trimmed
  }
  const generated = slugifyAcademicKey(prefix, name)
  expectValue(ID_PATTERN.test(generated), 'Enter a valid name to generate an identifier.')
  return generated
}

function handleWriteError(error: { code?: string; message?: string } | null, actionLabel = 'save') {
  if (!error) return
  if (isMissingRelationError(error)) {
    throw new RequestError(
      503,
      'Run prisma/campus-academics.sql in your Supabase SQL Editor first to enable live academic database writes.'
    )
  }
  if (error.code === '23505') {
    throw new RequestError(409, 'A record with this identifier or name already exists.')
  }
  if (error.code === '23503') {
    throw new RequestError(
      409,
      actionLabel === 'delete'
        ? 'Cannot delete this record because child academic records or student profiles depend on it.'
        : 'The parent academic record selected does not exist.'
    )
  }
  throw new RequestError(503, `Could not ${actionLabel} academic record.`)
}

async function assertNotReferencedByMaterials(
  filterField: 'university_id' | 'college_id' | 'department_id' | 'programme_id' | 'academic_course_id',
  targetId: string
) {
  const sb = supabaseAdmin()
  const res = await sb.from('courses').select('id,title,audience,audiences,academic_course_id').limit(1000)
  if (res.error) return // Pre-migration `courses` has no audience columns yet
  const rows = (res.data || []) as Record<string, unknown>[]
  const matches = rows.filter(row => {
    if (filterField === 'academic_course_id') {
      return row.academic_course_id === targetId
    }
    const groups = normalizeAudienceGroups(row.audiences, row.audience)
    return groups.some(g => g[filterField] === targetId)
  })
  if (matches.length > 0) {
    throw new RequestError(
      409,
      `Cannot delete because ${matches.length} course material(s) target or reference this record.`
    )
  }
}

export default campusRoute(
  ['GET', 'POST', 'DELETE'],
  async (req, res) => {
    const sb = supabaseAdmin()

    if (req.method === 'GET') {
      const { catalogue, source } = await loadAcademicCatalogue({ includeInactiveUniversities: true })
      const profileCountRes = await sb.from('campus_profiles').select('id', { count: 'exact', head: true })
      const profileCount = profileCountRes.error ? 0 : profileCountRes.count || 0
      return res.json({ ...catalogue, source, profileCount })
    }

    invalidateAcademicCatalogueCache()
    const body = req.body || {}
    const entity = String(body.entity || '')

    if (req.method === 'DELETE') {
      if (entity === 'university') {
        const id = field(body.id, 64, 'university ID')
        await assertNotReferencedByMaterials('university_id', id)
        const del = await sb.from('campus_universities').delete().eq('id', id)
        handleWriteError(del.error, 'delete')
        return res.json({ ok: true })
      }
      if (entity === 'college') {
        const id = field(body.id, 96, 'college ID')
        await assertNotReferencedByMaterials('college_id', id)
        const del = await sb.from('campus_colleges').delete().eq('id', id)
        handleWriteError(del.error, 'delete')
        return res.json({ ok: true })
      }
      if (entity === 'department') {
        const id = field(body.id, 128, 'department ID')
        await assertNotReferencedByMaterials('department_id', id)
        const del = await sb.from('campus_departments').delete().eq('id', id)
        handleWriteError(del.error, 'delete')
        return res.json({ ok: true })
      }
      if (entity === 'programme') {
        const id = field(body.id, 144, 'programme ID')
        await assertNotReferencedByMaterials('programme_id', id)
        // Check profiles & academic courses before clearing programme levels
        const profCheck = await sb.from('campus_profiles').select('id', { count: 'exact', head: true }).eq('programme_id', id)
        if (!profCheck.error && (profCheck.count || 0) > 0) {
          throw new RequestError(409, `Cannot delete programme because ${profCheck.count} student profile(s) use it.`)
        }
        const courseCheck = await sb.from('campus_academic_courses').select('id', { count: 'exact', head: true }).eq('programme_id', id)
        if (!courseCheck.error && (courseCheck.count || 0) > 0) {
          throw new RequestError(409, 'Cannot delete programme because academic courses still reference it.')
        }
        const lvlDel = await sb.from('campus_programme_levels').delete().eq('programme_id', id)
        handleWriteError(lvlDel.error, 'delete')
        const del = await sb.from('campus_programmes').delete().eq('id', id)
        handleWriteError(del.error, 'delete')
        return res.json({ ok: true })
      }
      if (entity === 'semester') {
        const university_id = field(body.university_id, 64, 'university')
        const code = field(body.code, 24, 'semester code')
        const del = await sb.from('campus_semesters').delete().eq('university_id', university_id).eq('code', code)
        handleWriteError(del.error, 'delete')
        return res.json({ ok: true })
      }
      if (entity === 'course') {
        const id = field(body.id, 64, 'course ID')
        await assertNotReferencedByMaterials('academic_course_id', id)
        const del = await sb.from('campus_academic_courses').delete().eq('id', id)
        handleWriteError(del.error, 'delete')
        return res.json({ ok: true })
      }
      expectValue(false, 'Unknown academic entity.')
    }

    // POST: Create or Update
    if (entity === 'university') {
      const name = field(body.name, 160, 'university name')
      const short_name = typeof body.short_name === 'string' ? body.short_name.trim().slice(0, 32) : ''
      const active = body.active !== false
      const isEdit = Boolean(body.isEdit && body.id)
      const id = isEdit
        ? field(body.id, 64, 'university ID')
        : cleanKey(body.id, 'uni', short_name || name).replace(/^uni-/, '')

      const save = isEdit
        ? await sb.from('campus_universities').update({ name, short_name, active }).eq('id', id)
        : await sb.from('campus_universities').insert({ id, name, short_name, active })
      handleWriteError(save.error)
      return res.status(isEdit ? 200 : 201).json({ ok: true, id })
    }

    if (entity === 'college') {
      const university_id = field(body.university_id, 64, 'university')
      const name = field(body.name, 160, 'college name')
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase().slice(0, 24) : ''
      const isEdit = Boolean(body.isEdit && body.id)
      const id = isEdit ? field(body.id, 96, 'college ID') : cleanKey(body.id, university_id, code || name)

      const save = isEdit
        ? await sb.from('campus_colleges').update({ name, code }).eq('id', id).eq('university_id', university_id)
        : await sb.from('campus_colleges').insert({ id, university_id, name, code })
      handleWriteError(save.error)
      return res.status(isEdit ? 200 : 201).json({ ok: true, id })
    }

    if (entity === 'department') {
      const college_id = field(body.college_id, 96, 'college')
      const name = field(body.name, 160, 'department name')
      const isEdit = Boolean(body.isEdit && body.id)
      const id = isEdit ? field(body.id, 128, 'department ID') : cleanKey(body.id, college_id, name)

      const save = isEdit
        ? await sb.from('campus_departments').update({ name }).eq('id', id).eq('college_id', college_id)
        : await sb.from('campus_departments').insert({ id, college_id, name })
      handleWriteError(save.error)
      return res.status(isEdit ? 200 : 201).json({ ok: true, id })
    }

    if (entity === 'programme') {
      const department_id = field(body.department_id, 128, 'department')
      const name = field(body.name, 160, 'programme name')
      const degree = typeof body.degree === 'string' && body.degree.trim() ? body.degree.trim().slice(0, 24) : 'B.Sc.'
      const levelsRaw: unknown[] = Array.isArray(body.levels) ? body.levels : []
      const levels = Array.from(new Set<string>(levelsRaw.map(x => String(x)))).filter(l => LEVEL_PATTERN.test(l)).sort()
      expectValue(levels.length >= 1 && levels.length <= 8, 'Select at least one applicable academic level (e.g. 100–400).')

      const isEdit = Boolean(body.isEdit && body.id)
      const id = isEdit ? field(body.id, 144, 'programme ID') : cleanKey(body.id, department_id, name)

      const save = isEdit
        ? await sb.from('campus_programmes').update({ name, degree }).eq('id', id).eq('department_id', department_id)
        : await sb.from('campus_programmes').insert({ id, department_id, name, degree })
      handleWriteError(save.error)

      // Sync levels safely
      const existingRes = await sb.from('campus_programme_levels').select('level').eq('programme_id', id)
      handleWriteError(existingRes.error)
      const existingLevels = ((existingRes.data || []) as { level: string }[]).map(r => r.level)

      const toAdd = levels.filter(l => !existingLevels.includes(l))
      const toRemove = existingLevels.filter(l => !levels.includes(l))

      if (toAdd.length > 0) {
        const ins = await sb
          .from('campus_programme_levels')
          .insert(toAdd.map(level => ({ programme_id: id, level })))
        handleWriteError(ins.error)
      }
      for (const rem of toRemove) {
        const del = await sb.from('campus_programme_levels').delete().eq('programme_id', id).eq('level', rem)
        handleWriteError(del.error, 'delete')
      }

      return res.status(isEdit ? 200 : 201).json({ ok: true, id })
    }

    if (entity === 'semester') {
      const university_id = field(body.university_id, 64, 'university')
      const code = field(body.code, 24, 'semester code')
      expectValue(/^[A-Za-z0-9_-]{1,24}$/.test(code), 'Use letters, numbers, or hyphens for semester code.')
      const name = field(body.name, 80, 'semester name')
      const sort_order = Math.max(1, Math.min(12, Number(body.sort_order) || 1))

      const save = await sb
        .from('campus_semesters')
        .upsert({ university_id, code, name, sort_order }, { onConflict: 'university_id,code' })
      handleWriteError(save.error)
      return res.json({ ok: true })
    }

    if (entity === 'course') {
      const university_id = field(body.university_id, 64, 'university')
      const code = field(body.code, 32, 'course code').toUpperCase()
      const title = field(body.title, 180, 'course title')
      const level = field(body.level, 8, 'academic level')
      expectValue(LEVEL_PATTERN.test(level), 'Choose a valid academic level.')
      const semester_code = field(body.semester_code, 24, 'semester')
      const college_id = body.college_id ? field(body.college_id, 96, 'college') : null
      const department_id = body.department_id ? field(body.department_id, 128, 'department') : null
      const programme_id = body.programme_id ? field(body.programme_id, 144, 'programme') : null
      const isEdit = Boolean(body.id)

      const payload = {
        university_id,
        college_id,
        department_id,
        programme_id,
        level,
        semester_code,
        code,
        title,
      }

      const save = isEdit
        ? await sb.from('campus_academic_courses').update(payload).eq('id', field(body.id, 64, 'course ID'))
        : await sb.from('campus_academic_courses').insert(payload)
      handleWriteError(save.error)
      return res.status(isEdit ? 200 : 201).json({ ok: true })
    }

    expectValue(false, 'Unknown academic entity.')
  },
  true
)
