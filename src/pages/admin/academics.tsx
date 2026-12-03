import { FormEvent, useMemo, useState } from 'react'
import CampusLayout from '../../components/CampusLayout'
import { adminPage } from '../../lib/campus-api'
import { campusFetch, useCampus } from '../../lib/campus-client'
import type { AcademicCatalogue } from '../../lib/academics'

export const getServerSideProps = adminPage

type AdminAcademicData = AcademicCatalogue & {
  source: 'database' | 'seed-fallback'
  profileCount: number
}

type Section = 'universities' | 'colleges' | 'departments' | 'programmes' | 'courses'

const ALL_LEVEL_OPTIONS = ['100', '200', '300', '400', '500', '600']

export default function AdminAcademicsPage() {
  const { data, error, reload } = useCampus<AdminAcademicData>('/api/admin/academics')
  const [section, setSection] = useState<Section>('colleges')
  const [selectedUni, setSelectedUni] = useState('lasustech')
  const [selectedCollege, setSelectedCollege] = useState('')
  const [selectedDept, setSelectedDept] = useState('')

  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null)

  // Forms
  const [uniForm, setUniForm] = useState({ id: '', name: '', short_name: '', active: true, isEdit: false })
  const [colForm, setColForm] = useState({ id: '', name: '', code: '', isEdit: false })
  const [deptForm, setDeptForm] = useState({ id: '', name: '', isEdit: false })
  const [progForm, setProgForm] = useState({
    id: '',
    name: '',
    degree: 'B.Sc.',
    levels: ['100', '200', '300', '400'],
    isEdit: false,
  })
  const [semForm, setSemForm] = useState({ code: '', name: '', sort_order: 1 })
  const [courseForm, setCourseForm] = useState({
    id: '',
    code: '',
    title: '',
    level: '100',
    semester_code: '1st',
    college_id: '',
    department_id: '',
  })

  const colleges = useMemo(
    () => (data?.colleges || []).filter(c => c.university_id === selectedUni),
    [data?.colleges, selectedUni]
  )
  const activeCollegeId = selectedCollege || colleges[0]?.id || ''
  const departments = useMemo(
    () => (data?.departments || []).filter(d => d.college_id === activeCollegeId),
    [data?.departments, activeCollegeId]
  )
  const activeDeptId = selectedDept || departments[0]?.id || ''
  const programmes = useMemo(
    () => (data?.programmes || []).filter(p => p.department_id === activeDeptId),
    [data?.programmes, activeDeptId]
  )
  const semesters = useMemo(
    () => (data?.semesters || []).filter(s => s.university_id === selectedUni),
    [data?.semesters, selectedUni]
  )
  const academicCourses = useMemo(
    () => (data?.courses || []).filter(c => c.university_id === selectedUni),
    [data?.courses, selectedUni]
  )

  async function mutate(payload: Record<string, unknown>, method: 'POST' | 'DELETE' = 'POST') {
    setBusy(true)
    setStatus(null)
    try {
      await campusFetch('/api/admin/academics', payload, method)
      setStatus({ text: method === 'DELETE' ? 'Record deleted.' : 'Academic structure saved.', kind: 'ok' })
      reload()
      return true
    } catch (e) {
      setStatus({ text: e instanceof Error ? e.message : 'Operation failed.', kind: 'err' })
      return false
    } finally {
      setBusy(false)
    }
  }

  async function submitUni(e: FormEvent) {
    e.preventDefault()
    if (await mutate({ entity: 'university', ...uniForm })) {
      setUniForm({ id: '', name: '', short_name: '', active: true, isEdit: false })
    }
  }

  async function submitCollege(e: FormEvent) {
    e.preventDefault()
    if (await mutate({ entity: 'college', university_id: selectedUni, ...colForm })) {
      setColForm({ id: '', name: '', code: '', isEdit: false })
    }
  }

  async function submitDept(e: FormEvent) {
    e.preventDefault()
    if (await mutate({ entity: 'department', college_id: activeCollegeId, ...deptForm })) {
      setDeptForm({ id: '', name: '', isEdit: false })
    }
  }

  async function submitProg(e: FormEvent) {
    e.preventDefault()
    if (await mutate({ entity: 'programme', department_id: activeDeptId, ...progForm })) {
      setProgForm({ id: '', name: '', degree: 'B.Sc.', levels: ['100', '200', '300', '400'], isEdit: false })
    }
  }

  async function submitSem(e: FormEvent) {
    e.preventDefault()
    if (await mutate({ entity: 'semester', university_id: selectedUni, ...semForm })) {
      setSemForm({ code: '', name: '', sort_order: 1 })
    }
  }

  async function submitCourse(e: FormEvent) {
    e.preventDefault()
    if (await mutate({ entity: 'course', university_id: selectedUni, ...courseForm })) {
      setCourseForm({ id: '', code: '', title: '', level: '100', semester_code: '1st', college_id: '', department_id: '' })
    }
  }

  function toggleProgLevel(lv: string) {
    setProgForm(prev => ({
      ...prev,
      levels: prev.levels.includes(lv) ? prev.levels.filter(x => x !== lv) : [...prev.levels, lv].sort(),
    }))
  }

  return (
    <CampusLayout admin title="Academic Structure Management">
      <p className="campus-muted">
        Manage universities, colleges, departments, degree programmes, applicable levels, semesters, and academic courses.
        Deletion is automatically blocked when child records, student profiles, or course materials depend on a record.
      </p>

      {data && (
        <div className="campus-actions" style={{ marginBottom: '1rem' }}>
          <span>
            <strong>{data.universities.length}</strong> Universit{data.universities.length === 1 ? 'y' : 'ies'} ·{' '}
            <strong>{data.colleges.length}</strong> Colleges ·{' '}
            <strong>{data.departments.length}</strong> Departments ·{' '}
            <strong>{data.programmes.length}</strong> Programmes ·{' '}
            <strong>{data.profileCount}</strong> Saved Device Profiles
          </span>
        </div>
      )}

      {data?.source === 'seed-fallback' && (
        <div className="campus-panel" role="status" style={{ borderColor: 'var(--accent)' }}>
          <strong>Verified LASUSTECH Seed Active (Read-Only Preview)</strong>
          <p className="campus-muted" style={{ marginBottom: 0 }}>
            The official LASUSTECH academic structure (5 colleges, 44 departments, 45 programmes) is currently served from the verified built-in seed.
            Run <code>prisma/campus-academics.sql</code> in your Supabase SQL Editor to persist edits and add new academic records in PostgreSQL.
          </p>
        </div>
      )}

      {(error || status) && (
        <p role={status?.kind === 'err' || error ? 'alert' : 'status'} style={{ fontWeight: 600 }}>
          {status?.text || error}
        </p>
      )}

      {/* Institution Context Selector + Section Tabs */}
      <div className="campus-panel" style={{ padding: '1rem 1.25rem' }}>
        <div className="campus-actions" style={{ justifyContent: 'space-between' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '.5rem', fontWeight: 600 }}>
            Institution:
            <select
              value={selectedUni}
              onChange={e => {
                setSelectedUni(e.target.value)
                setSelectedCollege('')
                setSelectedDept('')
              }}
              style={{ width: 'auto' }}
            >
              {(data?.universities || []).map(u => (
                <option key={u.id} value={u.id}>
                  {u.name} {u.active === false ? '(Inactive)' : ''}
                </option>
              ))}
            </select>
          </label>

          <div className="campus-actions">
            {(
              [
                ['universities', 'Universities'],
                ['colleges', 'Colleges'],
                ['departments', 'Departments'],
                ['programmes', 'Programmes & Levels'],
                ['courses', 'Semesters & Courses'],
              ] as [Section, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={section === key ? 'primary' : ''}
                onClick={() => setSection(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION: UNIVERSITIES */}
      {section === 'universities' && (
        <div className="campus-grid">
          <section className="campus-panel">
            <h2>{uniForm.isEdit ? 'Edit university' : 'Add university'}</h2>
            <form onSubmit={submitUni}>
              {!uniForm.isEdit && (
                <label>
                  Identifier slug (optional, e.g. lasu)
                  <input
                    value={uniForm.id}
                    placeholder="Auto-generated if blank"
                    onChange={e => setUniForm(f => ({ ...f, id: e.target.value }))}
                  />
                </label>
              )}
              <label>
                Full university name *
                <input
                  required
                  value={uniForm.name}
                  placeholder="e.g. Lagos State University"
                  onChange={e => setUniForm(f => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label>
                Short name / acronym
                <input
                  value={uniForm.short_name}
                  placeholder="e.g. LASU"
                  onChange={e => setUniForm(f => ({ ...f, short_name: e.target.value }))}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={uniForm.active}
                  onChange={e => setUniForm(f => ({ ...f, active: e.target.checked }))}
                />
                Available for student onboarding
              </label>
              <div className="campus-actions">
                <button type="submit" disabled={busy}>
                  {uniForm.isEdit ? 'Save changes' : 'Add university'}
                </button>
                {uniForm.isEdit && (
                  <button
                    type="button"
                    onClick={() => setUniForm({ id: '', name: '', short_name: '', active: true, isEdit: false })}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="campus-panel">
            <h2>Supported universities ({data?.universities.length || 0})</h2>
            {(data?.universities || []).map(u => (
              <article key={u.id}>
                <strong>{u.name}</strong> {u.short_name ? `(${u.short_name})` : ''}
                <p className="campus-muted">
                  ID: <code>{u.id}</code> · {u.active === false ? 'Hidden from onboarding' : 'Active'}
                </p>
                <div className="campus-actions">
                  <button
                    type="button"
                    onClick={() =>
                      setUniForm({
                        id: u.id,
                        name: u.name,
                        short_name: u.short_name || '',
                        active: u.active !== false,
                        isEdit: true,
                      })
                    }
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (confirm(`Delete university "${u.name}"? This is only allowed when it has no colleges or materials.`)) {
                        void mutate({ entity: 'university', id: u.id }, 'DELETE')
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </section>
        </div>
      )}

      {/* SECTION: COLLEGES */}
      {section === 'colleges' && (
        <div className="campus-grid">
          <section className="campus-panel">
            <h2>{colForm.isEdit ? 'Edit college' : 'Add college'}</h2>
            <form onSubmit={submitCollege}>
              <label>
                College name *
                <input
                  required
                  value={colForm.name}
                  placeholder="e.g. College of Engineering and Technology"
                  onChange={e => setColForm(f => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label>
                Short code (e.g. COET)
                <input
                  value={colForm.code}
                  placeholder="COET"
                  onChange={e => setColForm(f => ({ ...f, code: e.target.value }))}
                />
              </label>
              <div className="campus-actions">
                <button type="submit" disabled={busy || !selectedUni}>
                  {colForm.isEdit ? 'Save changes' : 'Add college'}
                </button>
                {colForm.isEdit && (
                  <button type="button" onClick={() => setColForm({ id: '', name: '', code: '', isEdit: false })}>
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="campus-panel">
            <h2>Colleges ({colleges.length})</h2>
            {colleges.map(c => {
              const deptTotal = (data?.departments || []).filter(d => d.college_id === c.id).length
              return (
                <article key={c.id}>
                  <strong>{c.name}</strong> {c.code ? `(${c.code})` : ''}
                  <p className="campus-muted">{deptTotal} departments</p>
                  <div className="campus-actions">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCollege(c.id)
                        setSection('departments')
                      }}
                    >
                      View departments →
                    </button>
                    <button
                      type="button"
                      onClick={() => setColForm({ id: c.id, name: c.name, code: c.code || '', isEdit: true })}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Delete college "${c.name}"?`)) {
                          void mutate({ entity: 'college', id: c.id }, 'DELETE')
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              )
            })}
          </section>
        </div>
      )}

      {/* SECTION: DEPARTMENTS */}
      {section === 'departments' && (
        <div className="campus-grid">
          <section className="campus-panel">
            <h2>{deptForm.isEdit ? 'Edit department' : 'Add department'}</h2>
            <label style={{ marginBottom: '.75rem' }}>
              College
              <select
                value={activeCollegeId}
                onChange={e => {
                  setSelectedCollege(e.target.value)
                  setSelectedDept('')
                }}
              >
                {colleges.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.code ? ` (${c.code})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <form onSubmit={submitDept}>
              <label>
                Department name *
                <input
                  required
                  value={deptForm.name}
                  placeholder="e.g. Mechanical Engineering"
                  onChange={e => setDeptForm(f => ({ ...f, name: e.target.value }))}
                />
              </label>
              <div className="campus-actions">
                <button type="submit" disabled={busy || !activeCollegeId}>
                  {deptForm.isEdit ? 'Save changes' : 'Add department'}
                </button>
                {deptForm.isEdit && (
                  <button type="button" onClick={() => setDeptForm({ id: '', name: '', isEdit: false })}>
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="campus-panel">
            <h2>Departments in selected college ({departments.length})</h2>
            {departments.map(d => {
              const progList = (data?.programmes || []).filter(p => p.department_id === d.id)
              return (
                <article key={d.id}>
                  <strong>{d.name}</strong>
                  <p className="campus-muted">
                    {progList.length} programme(s): {progList.map(p => p.name).join(', ') || 'None yet'}
                  </p>
                  <div className="campus-actions">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDept(d.id)
                        setSection('programmes')
                      }}
                    >
                      Manage programmes →
                    </button>
                    <button type="button" onClick={() => setDeptForm({ id: d.id, name: d.name, isEdit: true })}>
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Delete department "${d.name}"?`)) {
                          void mutate({ entity: 'department', id: d.id }, 'DELETE')
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              )
            })}
          </section>
        </div>
      )}

      {/* SECTION: PROGRAMMES & LEVELS */}
      {section === 'programmes' && (
        <div className="campus-grid">
          <section className="campus-panel">
            <h2>{progForm.isEdit ? 'Edit programme & levels' : 'Add programme'}</h2>
            <label style={{ marginBottom: '.65rem' }}>
              College
              <select
                value={activeCollegeId}
                onChange={e => {
                  setSelectedCollege(e.target.value)
                  setSelectedDept('')
                }}
              >
                {colleges.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.code ? ` (${c.code})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ marginBottom: '.75rem' }}>
              Department
              <select value={activeDeptId} onChange={e => setSelectedDept(e.target.value)}>
                {departments.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>

            <form onSubmit={submitProg}>
              <label>
                Programme name *
                <input
                  required
                  value={progForm.name}
                  placeholder="e.g. Actuarial Science"
                  onChange={e => setProgForm(f => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label>
                Degree award
                <select value={progForm.degree} onChange={e => setProgForm(f => ({ ...f, degree: e.target.value }))}>
                  {['B.Sc.', 'B.Eng.', 'B.Tech.', 'B.Agric.', 'B.A.', 'LL.B.'].map(deg => (
                    <option key={deg} value={deg}>
                      {deg}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset>
                <legend>Applicable academic levels *</legend>
                <div className="campus-actions">
                  {ALL_LEVEL_OPTIONS.map(lv => (
                    <label key={lv} style={{ minHeight: 'auto' }}>
                      <input
                        type="checkbox"
                        checked={progForm.levels.includes(lv)}
                        onChange={() => toggleProgLevel(lv)}
                      />
                      {lv}L
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="campus-actions">
                <button type="submit" disabled={busy || !activeDeptId || progForm.levels.length === 0}>
                  {progForm.isEdit ? 'Save programme' : 'Add programme'}
                </button>
                {progForm.isEdit && (
                  <button
                    type="button"
                    onClick={() =>
                      setProgForm({ id: '', name: '', degree: 'B.Sc.', levels: ['100', '200', '300', '400'], isEdit: false })
                    }
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="campus-panel">
            <h2>Programmes in selected department ({programmes.length})</h2>
            {programmes.map(p => {
              const pLevels = (data?.levels || [])
                .filter(l => l.programme_id === p.id)
                .map(l => l.level)
                .sort((a, b) => Number(a) - Number(b))
              return (
                <article key={p.id}>
                  <strong>
                    {p.degree ? `${p.degree} ` : ''}
                    {p.name}
                  </strong>
                  <p className="campus-muted">Levels: {pLevels.map(l => `${l}L`).join(', ')}</p>
                  <div className="campus-actions">
                    <button
                      type="button"
                      onClick={() =>
                        setProgForm({
                          id: p.id,
                          name: p.name,
                          degree: p.degree || 'B.Sc.',
                          levels: pLevels,
                          isEdit: true,
                        })
                      }
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Delete programme "${p.name}"?`)) {
                          void mutate({ entity: 'programme', id: p.id }, 'DELETE')
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              )
            })}
          </section>
        </div>
      )}

      {/* SECTION: SEMESTERS & ACADEMIC COURSES */}
      {section === 'courses' && (
        <div className="campus-grid">
          <section className="campus-panel">
            <h2>Semesters ({semesters.length})</h2>
            <form onSubmit={submitSem} style={{ marginBottom: '1rem' }}>
              <label>
                Code (e.g. 1st, 2nd)
                <input
                  required
                  value={semForm.code}
                  placeholder="1st"
                  onChange={e => setSemForm(f => ({ ...f, code: e.target.value }))}
                />
              </label>
              <label>
                Display name
                <input
                  required
                  value={semForm.name}
                  placeholder="First Semester"
                  onChange={e => setSemForm(f => ({ ...f, name: e.target.value }))}
                />
              </label>
              <button type="submit" disabled={busy}>
                Save semester
              </button>
            </form>
            {semesters.map(s => (
              <article key={s.code}>
                <strong>{s.name}</strong> (<code>{s.code}</code>)
                <div className="campus-actions" style={{ marginTop: '.35rem' }}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (confirm(`Delete semester "${s.name}"?`)) {
                        void mutate({ entity: 'semester', university_id: selectedUni, code: s.code }, 'DELETE')
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </section>

          <section className="campus-panel">
            <h2>Academic courses catalogue ({academicCourses.length})</h2>
            <form onSubmit={submitCourse} style={{ marginBottom: '1rem' }}>
              <label>
                Course code *
                <input
                  required
                  value={courseForm.code}
                  placeholder="e.g. MEC 201"
                  onChange={e => setCourseForm(f => ({ ...f, code: e.target.value }))}
                />
              </label>
              <label>
                Course title *
                <input
                  required
                  value={courseForm.title}
                  placeholder="e.g. Engineering Thermodynamics I"
                  onChange={e => setCourseForm(f => ({ ...f, title: e.target.value }))}
                />
              </label>
              <label>
                Level *
                <select value={courseForm.level} onChange={e => setCourseForm(f => ({ ...f, level: e.target.value }))}>
                  {ALL_LEVEL_OPTIONS.map(lv => (
                    <option key={lv} value={lv}>
                      {lv} Level
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Semester *
                <select
                  value={courseForm.semester_code}
                  onChange={e => setCourseForm(f => ({ ...f, semester_code: e.target.value }))}
                >
                  {semesters.map(s => (
                    <option key={s.code} value={s.code}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                College (optional — leave blank for general courses like GST)
                <select
                  value={courseForm.college_id}
                  onChange={e => setCourseForm(f => ({ ...f, college_id: e.target.value, department_id: '' }))}
                >
                  <option value="">All colleges (University-wide)</option>
                  {colleges.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={busy}>
                {courseForm.id ? 'Update course' : 'Add course to catalogue'}
              </button>
            </form>

            {academicCourses.map(c => (
              <article key={c.id}>
                <strong>{c.code}</strong> — {c.title}
                <p className="campus-muted">
                  {c.level}L · {c.semester_code} Semester
                </p>
                <div className="campus-actions">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (confirm(`Delete course "${c.code}" from catalogue?`)) {
                        void mutate({ entity: 'course', id: c.id }, 'DELETE')
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </section>
        </div>
      )}
    </CampusLayout>
  )
}
