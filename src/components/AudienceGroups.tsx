import { useEffect, useMemo, useState } from 'react'
import { useCampus } from '../lib/campus-client'
import type { Audience } from '../lib/campus-api'
import {
  buildAudiencesFromMatrix,
  describeAudienceGroups,
  MAX_AUDIENCE_GROUPS,
  parseMatrixFromAudiences,
  type AudienceMatrixState,
} from '../lib/targeting'

type Entry = {
  id: string
  name: string
  short_name?: string
  code?: string
  university_id?: string
  college_id?: string
  department_id?: string
}

type Catalog = {
  universities: Entry[]
  colleges: Entry[]
  departments: Entry[]
  programmes: Entry[]
  levels: { programme_id: string; level: string }[]
}

export default function AudienceGroups({
  value,
  onChange,
  strictByDefault = false,
}: {
  value: Audience[]
  onChange: (next: Audience[]) => void
  strictByDefault?: boolean
}) {
  const { data, error } = useCampus<Catalog>('/api/academics')
  const [customMode, setCustomMode] = useState(false)
  const [deptSearch, setDeptSearch] = useState('')
  const [showAllCollegeDepts, setShowAllCollegeDepts] = useState(false)
  const [message, setMessage] = useState('')

  const defaultUni = data?.universities?.[0]?.id || 'lasustech'
  const isBroadcast = value.length === 0
  const hasSpecificUnit = value.some(
    g => Boolean(g.college_id || g.department_id || g.programme_id || g.level)
  )

  const parsedMatrix = useMemo(
    () => (isBroadcast ? null : parseMatrixFromAudiences(value, data)),
    [value, data, isBroadcast]
  )

  // Automatically switch to custom rows only if an existing item has asymmetric rules
  useEffect(() => {
    if (!isBroadcast && value.length > 0 && !parsedMatrix && data) {
      setCustomMode(true)
    }
  }, [isBroadcast, value.length, parsedMatrix, data])

  const matrix: AudienceMatrixState = parsedMatrix || {
    universityId: value[0]?.university_id || defaultUni,
    collegeIds: [],
    departmentIds: [],
    levels: [],
  }

  const universities = data?.universities || []
  const colleges = useMemo(
    () => (data?.colleges || []).filter(c => c.university_id === matrix.universityId),
    [data?.colleges, matrix.universityId]
  )

  const availableDepartments = useMemo(() => {
    const allUniCollegeIds = new Set(colleges.map(c => c.id))
    const base = (data?.departments || []).filter(d =>
      matrix.collegeIds.length > 0
        ? Boolean(d.college_id && matrix.collegeIds.includes(d.college_id))
        : Boolean(d.college_id && allUniCollegeIds.has(d.college_id))
    )
    if (!deptSearch.trim()) return base
    const q = deptSearch.toLowerCase().trim()
    return base.filter(d => d.name.toLowerCase().includes(q))
  }, [data?.departments, colleges, matrix.collegeIds, deptSearch])

  const allLevels = useMemo(() => {
    const raw = [...new Set((data?.levels || []).map(l => l.level))].sort(
      (a, b) => Number(a) - Number(b)
    )
    return raw.length > 0 ? raw : ['100', '200', '300', '400', '500']
  }, [data?.levels])

  function applyMatrix(nextMatrix: AudienceMatrixState) {
    setMessage('')
    const nextAudiences = buildAudiencesFromMatrix(nextMatrix, data) as Audience[]
    if (nextAudiences.length > MAX_AUDIENCE_GROUPS) {
      setMessage(
        `That selection produces ${nextAudiences.length} combinations (limit ${MAX_AUDIENCE_GROUPS}). Tip: use "All Departments" or "All Levels" to target whole colleges cleanly.`
      )
      return
    }
    onChange(nextAudiences)
  }

  function switchToMatrix() {
    setCustomMode(false)
    setMessage('')
    if (value.length === 0) {
      onChange([{ university_id: defaultUni }])
    } else if (!parsedMatrix) {
      onChange([{ university_id: value[0]?.university_id || defaultUni }])
    }
  }

  function switchToBroadcast() {
    setCustomMode(false)
    setMessage('')
    onChange([])
  }

  function switchToCustomRows() {
    setCustomMode(true)
    setMessage('')
    if (value.length === 0) {
      onChange([{ university_id: defaultUni }])
    }
  }

  function toggleLevel(lvl: string) {
    const exists = matrix.levels.includes(lvl)
    const nextLevels = exists
      ? matrix.levels.filter(x => x !== lvl)
      : [...matrix.levels, lvl]
    applyMatrix({ ...matrix, levels: nextLevels })
  }

  function checkAllLevels() {
    applyMatrix({ ...matrix, levels: [...allLevels] })
  }

  function clearLevelsFilter() {
    if (matrix.collegeIds.length === 0 && matrix.departmentIds.length === 0) {
      switchToBroadcast()
      return
    }
    applyMatrix({ ...matrix, levels: [] })
  }

  function toggleCollege(collegeId: string) {
    const exists = matrix.collegeIds.includes(collegeId)
    const nextColleges = exists
      ? matrix.collegeIds.filter(x => x !== collegeId)
      : [...matrix.collegeIds, collegeId]
    // Prune any checked departments belonging to an unchecked college
    const validCollegesSet = new Set(nextColleges)
    const nextDepts =
      nextColleges.length === 0
        ? matrix.departmentIds
        : matrix.departmentIds.filter(dId => {
            const dept = data?.departments.find(d => d.id === dId)
            return Boolean(dept?.college_id && validCollegesSet.has(dept.college_id))
          })
    applyMatrix({ ...matrix, collegeIds: nextColleges, departmentIds: nextDepts })
  }

  function checkAllColleges() {
    applyMatrix({
      ...matrix,
      collegeIds: colleges.map(c => c.id),
      departmentIds: [],
    })
  }

  function clearCollegesFilter() {
    if (matrix.levels.length === 0) {
      switchToBroadcast()
      return
    }
    applyMatrix({
      ...matrix,
      collegeIds: [],
      departmentIds: [],
    })
  }

  function toggleDepartment(dept: Entry) {
    const exists = matrix.departmentIds.includes(dept.id)
    const nextDepts = exists
      ? matrix.departmentIds.filter(x => x !== dept.id)
      : [...matrix.departmentIds, dept.id]
    const nextColleges =
      !exists && dept.college_id && matrix.collegeIds.length > 0 && !matrix.collegeIds.includes(dept.college_id)
        ? [...matrix.collegeIds, dept.college_id]
        : matrix.collegeIds
    applyMatrix({
      ...matrix,
      collegeIds: nextColleges,
      departmentIds: nextDepts,
    })
  }

  function checkAllShownDepartments() {
    const shownIds = availableDepartments.map(d => d.id)
    const mergedDepts = [...new Set([...matrix.departmentIds, ...shownIds])]
    const parentCols = availableDepartments
      .map(d => d.college_id)
      .filter((c): c is string => Boolean(c))
    const mergedCols =
      matrix.collegeIds.length > 0
        ? [...new Set([...matrix.collegeIds, ...parentCols])]
        : [...new Set(parentCols)]
    applyMatrix({
      ...matrix,
      collegeIds: mergedCols,
      departmentIds: mergedDepts,
    })
  }

  function clearDepartmentsFilter() {
    applyMatrix({ ...matrix, departmentIds: [] })
  }

  function replaceCustomRow(i: number, group: Audience) {
    const cleaned = Object.fromEntries(
      Object.entries(group).filter(([, v]) => Boolean(v))
    ) as Audience
    onChange(value.map((item, n) => (n === i ? cleaned : item)))
  }

  const collegeCodeById = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of colleges) {
      map.set(c.id, c.code || c.name)
    }
    return map
  }, [colleges])

  return (
    <fieldset className="audience-fieldset" data-testid="audience-groups-fieldset">
      <legend>Audience Targeting</legend>

      {/* Top Mode Switcher */}
      <div className="campus-actions" role="group" aria-label="Targeting mode" style={{ marginBottom: '.35rem' }}>
        <button
          type="button"
          className={`ads-preset-btn${!isBroadcast && !customMode ? ' active' : ''}`}
          onClick={switchToMatrix}
          data-testid="audience-mode-matrix"
        >
          Check Colleges, Depts &amp; Levels
        </button>
        <button
          type="button"
          className={`ads-preset-btn${isBroadcast ? ' active' : ''}`}
          onClick={switchToBroadcast}
          data-testid="audience-mode-broadcast"
        >
          All Colleges, Depts &amp; Levels (Everyone)
        </button>
        <button
          type="button"
          className={`ads-preset-btn${!isBroadcast && customMode ? ' active' : ''}`}
          onClick={switchToCustomRows}
          data-testid="audience-mode-custom"
        >
          Custom Rule Rows
        </button>
      </div>

      {/* Live Target Summary Banner */}
      <p className="audience-summary-text" data-testid="audience-summary-text">
        {!isBroadcast ? (
          hasSpecificUnit ? (
            <>
              <strong>Selected recipients ({value.length} group{value.length === 1 ? '' : 's'}):</strong>{' '}
              <strong>{describeAudienceGroups(value, data as any)}</strong>. Students outside the checked groups will NOT see this.
            </>
          ) : strictByDefault ? (
            <span style={{ color: 'var(--warning)', fontWeight: 600 }}>
              Check one or more Levels, Colleges, or Departments below — or click &ldquo;All Colleges, Depts &amp; Levels (Everyone)&rdquo; above to send to the entire campus at once.
            </span>
          ) : (
            `Targeted to: ${describeAudienceGroups(value, data as any)}`
          )
        ) : (
          <>
            <strong>All Colleges, Departments &amp; Levels selected:</strong> Every student across the entire campus will receive this update at once.
          </>
        )}
      </p>
      {error && <p role="alert">{error}</p>}

      {/* ─── MODE 1: INTERACTIVE CHECKABLE COLLEGES, DEPTS & LEVELS MATRIX ─── */}
      {!isBroadcast && !customMode && (
        <div className="audience-matrix-stack">
          {universities.length > 1 && (
            <label className="campus-field" style={{ maxWidth: '22rem' }}>
              <span>University</span>
              <select
                value={matrix.universityId}
                onChange={e =>
                  applyMatrix({
                    universityId: e.target.value,
                    collegeIds: [],
                    departmentIds: [],
                    levels: matrix.levels,
                  })
                }
              >
                {universities.map(u => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* 1. CHECKABLE LEVELS */}
          <div className="audience-matrix-group">
            <div className="audience-matrix-head">
              <strong>1. Levels to Receive Update</strong>
              <div className="audience-quick-links">
                <button
                  type="button"
                  className="audience-mini-action"
                  onClick={checkAllLevels}
                  data-testid="audience-check-all-levels"
                >
                  Check All Levels
                </button>
                {matrix.levels.length > 0 && (
                  <button
                    type="button"
                    className="audience-mini-action"
                    onClick={clearLevelsFilter}
                  >
                    All Levels (No Filter)
                  </button>
                )}
              </div>
            </div>

            <div className="audience-chip-grid" role="group" aria-label="Select academic levels">
              <button
                type="button"
                role="checkbox"
                aria-checked={matrix.levels.length === 0 && hasSpecificUnit}
                className={`audience-check-chip${matrix.levels.length === 0 && hasSpecificUnit ? ' checked' : ''}`}
                onClick={clearLevelsFilter}
                title="Include every level in the selected colleges/departments"
              >
                <span className="audience-check-box" aria-hidden="true">
                  {matrix.levels.length === 0 && hasSpecificUnit ? '✓' : ''}
                </span>
                <span>All Levels</span>
              </button>

              {allLevels.map(lvl => {
                const checked = matrix.levels.includes(lvl)
                return (
                  <button
                    key={lvl}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className={`audience-check-chip${checked ? ' checked' : ''}`}
                    onClick={() => toggleLevel(lvl)}
                    data-testid={`audience-level-${lvl}`}
                  >
                    <span className="audience-check-box" aria-hidden="true">
                      {checked ? '✓' : ''}
                    </span>
                    <span>{lvl} Level</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 2. CHECKABLE COLLEGES */}
          <div className="audience-matrix-group">
            <div className="audience-matrix-head">
              <strong>2. Colleges to Receive Update</strong>
              <div className="audience-quick-links">
                <button
                  type="button"
                  className="audience-mini-action"
                  onClick={checkAllColleges}
                  disabled={!colleges.length}
                  data-testid="audience-check-all-colleges"
                >
                  Check All Colleges
                </button>
                {matrix.collegeIds.length > 0 && (
                  <button
                    type="button"
                    className="audience-mini-action"
                    onClick={clearCollegesFilter}
                  >
                    All Colleges (No Filter)
                  </button>
                )}
              </div>
            </div>

            <div className="audience-chip-grid" role="group" aria-label="Select colleges">
              <button
                type="button"
                role="checkbox"
                aria-checked={matrix.collegeIds.length === 0 && matrix.departmentIds.length === 0 && hasSpecificUnit}
                className={`audience-check-chip${
                  matrix.collegeIds.length === 0 && matrix.departmentIds.length === 0 && hasSpecificUnit
                    ? ' checked'
                    : ''
                }`}
                onClick={clearCollegesFilter}
                title="Include every college"
              >
                <span className="audience-check-box" aria-hidden="true">
                  {matrix.collegeIds.length === 0 && matrix.departmentIds.length === 0 && hasSpecificUnit
                    ? '✓'
                    : ''}
                </span>
                <span>All Colleges</span>
              </button>

              {colleges.map(col => {
                const checked = matrix.collegeIds.includes(col.id)
                return (
                  <button
                    key={col.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className={`audience-check-chip${checked ? ' checked' : ''}`}
                    onClick={() => toggleCollege(col.id)}
                    data-testid={`audience-college-${col.id}`}
                  >
                    <span className="audience-check-box" aria-hidden="true">
                      {checked ? '✓' : ''}
                    </span>
                    <span>{col.code ? `${col.code} — ${col.name}` : col.name}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 3. CHECKABLE DEPARTMENTS */}
          <div className="audience-matrix-group">
            <div className="audience-matrix-head">
              <strong>
                3. Departments{' '}
                <span className="campus-muted" style={{ fontWeight: 500, fontSize: '.78rem' }}>
                  {matrix.departmentIds.length > 0
                    ? `(${matrix.departmentIds.length} checked)`
                    : matrix.collegeIds.length > 0
                    ? '(All departments in checked college(s))'
                    : '(All departments)'}
                </span>
              </strong>
              <div className="audience-quick-links">
                {matrix.collegeIds.length === 0 && matrix.departmentIds.length === 0 && (
                  <button
                    type="button"
                    className="audience-mini-action"
                    onClick={() => setShowAllCollegeDepts(s => !s)}
                  >
                    {showAllCollegeDepts ? 'Hide department list' : 'Pick specific departments'}
                  </button>
                )}
                {(matrix.collegeIds.length > 0 || showAllCollegeDepts || matrix.departmentIds.length > 0) && (
                  <>
                    <button
                      type="button"
                      className="audience-mini-action"
                      onClick={checkAllShownDepartments}
                      disabled={!availableDepartments.length}
                      data-testid="audience-check-all-depts"
                    >
                      Check All Shown
                    </button>
                    {matrix.departmentIds.length > 0 && (
                      <button
                        type="button"
                        className="audience-mini-action"
                        onClick={clearDepartmentsFilter}
                      >
                        All Departments (No Filter)
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {matrix.collegeIds.length === 0 && matrix.departmentIds.length === 0 && !showAllCollegeDepts ? (
              <p className="campus-muted" style={{ margin: 0, fontSize: '.8rem' }}>
                All departments across all colleges will be included for your checked level(s). Check a college above (or click <em>Pick specific departments</em>) to narrow by department.
              </p>
            ) : (
              <>
                {(availableDepartments.length > 6 || deptSearch.trim()) && (
                  <input
                    type="search"
                    className="audience-dept-search"
                    placeholder="Filter departments by name…"
                    value={deptSearch}
                    onChange={e => setDeptSearch(e.target.value)}
                  />
                )}

                <div className="audience-chip-grid depts" role="group" aria-label="Select departments">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={matrix.departmentIds.length === 0}
                    className={`audience-check-chip${matrix.departmentIds.length === 0 ? ' checked' : ''}`}
                    onClick={clearDepartmentsFilter}
                  >
                    <span className="audience-check-box" aria-hidden="true">
                      {matrix.departmentIds.length === 0 ? '✓' : ''}
                    </span>
                    <span>
                      {matrix.collegeIds.length > 0
                        ? 'All Departments in Checked College(s)'
                        : 'All Departments'}
                    </span>
                  </button>

                  {availableDepartments.map(dept => {
                    const checked = matrix.departmentIds.includes(dept.id)
                    const showColPrefix = matrix.collegeIds.length !== 1 && dept.college_id
                    const colPrefix = showColPrefix ? collegeCodeById.get(dept.college_id!) : ''
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        className={`audience-check-chip${checked ? ' checked' : ''}`}
                        onClick={() => toggleDepartment(dept)}
                        data-testid={`audience-dept-${dept.id}`}
                      >
                        <span className="audience-check-box" aria-hidden="true">
                          {checked ? '✓' : ''}
                        </span>
                        <span>{colPrefix ? `${colPrefix} · ${dept.name}` : dept.name}</span>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ─── MODE 2: CUSTOM ASYMMETRIC RULE ROWS ─── */}
      {!isBroadcast && customMode && (
        <>
          {value.map((g, i) => {
            const rowColleges = (data?.colleges || []).filter(
              item => item.university_id === g.university_id
            )
            const rowDepartments = (data?.departments || []).filter(
              item => item.college_id === g.college_id
            )
            const rowProgrammes = (data?.programmes || []).filter(
              item => item.department_id === g.department_id
            )
            const rowLevels = [
              ...new Set(
                (data?.levels || [])
                  .filter(item => !g.programme_id || item.programme_id === g.programme_id)
                  .map(item => item.level)
              ),
            ].sort((a, b) => Number(a) - Number(b))

            return (
              <div
                className="campus-row"
                key={i}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))',
                  gap: '.6rem',
                  alignItems: 'end',
                  borderTop: '1px solid var(--border)',
                  padding: '.75rem 0',
                }}
              >
                <label style={{ display: 'grid', gap: '.25rem', fontSize: '.82rem' }}>
                  University *
                  <select
                    required
                    value={g.university_id || ''}
                    onChange={e => replaceCustomRow(i, { university_id: e.target.value })}
                  >
                    <option value="">Choose university</option>
                    {universities.map(x => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: 'grid', gap: '.25rem', fontSize: '.82rem' }}>
                  College
                  <select
                    value={g.college_id || ''}
                    disabled={!g.university_id}
                    onChange={e =>
                      replaceCustomRow(i, {
                        university_id: g.university_id,
                        college_id: e.target.value,
                      })
                    }
                  >
                    <option value="">All colleges</option>
                    {rowColleges.map(x => (
                      <option key={x.id} value={x.id}>
                        {x.code ? `${x.code} — ${x.name}` : x.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: 'grid', gap: '.25rem', fontSize: '.82rem' }}>
                  Department
                  <select
                    value={g.department_id || ''}
                    disabled={!g.college_id}
                    onChange={e =>
                      replaceCustomRow(i, {
                        university_id: g.university_id,
                        college_id: g.college_id,
                        department_id: e.target.value,
                      })
                    }
                  >
                    <option value="">All departments</option>
                    {rowDepartments.map(x => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>

                {rowProgrammes.length > 1 && (
                  <label style={{ display: 'grid', gap: '.25rem', fontSize: '.82rem' }}>
                    Programme
                    <select
                      value={g.programme_id || ''}
                      onChange={e =>
                        replaceCustomRow(i, { ...g, programme_id: e.target.value, level: '' })
                      }
                    >
                      <option value="">All programmes</option>
                      {rowProgrammes.map(x => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label style={{ display: 'grid', gap: '.25rem', fontSize: '.82rem' }}>
                  Level
                  <select
                    value={g.level || ''}
                    onChange={e => replaceCustomRow(i, { ...g, level: e.target.value })}
                  >
                    <option value="">All levels</option>
                    {(rowLevels.length ? rowLevels : ['100', '200', '300', '400', '500']).map(x => (
                      <option key={x} value={x}>
                        {x}L
                      </option>
                    ))}
                  </select>
                </label>

                <div>
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => onChange(value.filter((_, n) => n !== i))}
                  >
                    Remove rule
                  </button>
                </div>
              </div>
            )
          })}

          <div className="campus-actions" style={{ marginTop: '.5rem' }}>
            <button
              type="button"
              className="onboarding-btn-secondary"
              disabled={!data || value.length >= MAX_AUDIENCE_GROUPS}
              onClick={() => {
                if (!data?.universities.length) {
                  setMessage('Add a university in Academic Structure first.')
                  return
                }
                onChange([...value, { university_id: data.universities[0].id }])
              }}
            >
              + Add another custom rule
            </button>
          </div>
        </>
      )}

      {message && (
        <p role="status" style={{ fontSize: '.8rem', marginTop: '.4rem', color: 'var(--warning)' }}>
          {message}
        </p>
      )}
    </fieldset>
  )
}
