import { type AcademicCatalogue, readProfile } from '../../lib/academics'
import { campusRoute, database, expectValue } from '../../lib/campus-api'
import { campusDevice } from '../../lib/campus-session'
import { supabaseAdmin } from '../../lib/supabase'

export default campusRoute(['GET','PUT'], async (req, res) => {
  const device = campusDevice(req, res)
  const db = supabaseAdmin()
  if (req.method === 'PUT') {
    const profile = readProfile(req.body)
    expectValue(profile, 'Choose a valid university, college, department, programme and level.')
    // Composite foreign keys enforce the complete hierarchy in the same transaction as the write.
    const result = await db.from('campus_profiles').upsert({
      id: device, ...profile, updated_at: new Date().toISOString(),
    })
    expectValue(result.error?.code !== '23503', 'These academic choices have changed. Reload and select again.')
    database(result)
    return res.json({ profile })
  }

  const [universities, colleges, departments, programmes, levels, profile] = await Promise.all([
    db.from('campus_universities').select('id,name').order('name'),
    db.from('campus_colleges').select('id,name,university_id').order('name'),
    db.from('campus_departments').select('id,name,college_id').order('name'),
    db.from('campus_programmes').select('id,name,department_id').order('name'),
    db.from('campus_programme_levels').select('programme_id,level').order('level'),
    db.from('campus_profiles').select('university_id,college_id,department_id,programme_id,level').eq('id',device).maybeSingle(),
  ])
  const catalogue: AcademicCatalogue = {
    universities: database(universities) || [], colleges: database(colleges) || [],
    departments: database(departments) || [], programmes: database(programmes) || [], levels: database(levels) || [],
  }
  res.json({ ...catalogue, profile: database(profile) })
})
