import { useState } from 'react'
import { useCampus } from '../lib/campus-client'
import type { Audience } from '../lib/campus-api'
import { describeAudienceGroups } from '../lib/targeting'

type Entry = { id: string; name: string; short_name?: string; code?: string; university_id?: string; college_id?: string; department_id?: string }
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
  const [message, setMessage] = useState('')

  const isBroadcast = value.length === 0
  const hasSpecificUnit = value.some(
    g => Boolean(g.college_id || g.department_id || g.programme_id || g.level)
  )

  function replace(i: number, group: Audience) {
    const cleaned = Object.fromEntries(Object.entries(group).filter(([, v]) => Boolean(v))) as Audience
    onChange(value.map((item, n) => (n === i ? cleaned : item)))
  }

  function switchToTargeted() {
    const defaultUni = data?.universities?.[0]?.id || 'lasustech'
    if (value.length === 0) {
      onChange([{ university_id: defaultUni }])
    }
  }

  function switchToBroadcast() {
    onChange([])
  }

  return (
    <fieldset className="audience-fieldset">
      <legend>Audience Targeting</legend>

      <div className="campus-actions" role="group" aria-label="Targeting mode" style={{ marginBottom: '.25rem' }}>
        <button
          type="button"
          className={`ads-preset-btn${!isBroadcast ? ' active' : ''}`}
          onClick={switchToTargeted}
        >
          Specific College / Dept / Level
        </button>
        <button
          type="button"
          className={`ads-preset-btn${isBroadcast ? ' active' : ''}`}
          onClick={switchToBroadcast}
        >
          Campus-Wide Broadcast (Everyone)
        </button>
      </div>

      <p className="audience-summary-text">
        {!isBroadcast ? (
          hasSpecificUnit ? (
            <>
              <strong>Strict isolation active:</strong> Visible ONLY to{' '}
              <strong>{describeAudienceGroups(value, data as any)}</strong>. Other colleges, departments, and levels will NOT see this.
            </>
          ) : strictByDefault ? (
            <span style={{ color: 'var(--warning)', fontWeight: 600 }}>
              Select at least a College, Department, or Level below so this update is isolated to the right students (or switch to Campus-Wide Broadcast above).
            </span>
          ) : (
            `Targeted to: ${describeAudienceGroups(value, data as any)}`
          )
        ) : (
          'Campus-Wide Broadcast: Visible to all colleges, departments, and levels across the platform.'
        )}
      </p>
      {error && <p role="alert">{error}</p>}

      {value.map((g, i) => {
        const universities = data?.universities || []
        const colleges = (data?.colleges || []).filter(item => item.university_id === g.university_id)
        const departments = (data?.departments || []).filter(item => item.college_id === g.college_id)
        const programmes = (data?.programmes || []).filter(item => item.department_id === g.department_id)
        const levels = [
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
                onChange={e => replace(i, { university_id: e.target.value })}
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
                onChange={e => replace(i, { university_id: g.university_id, college_id: e.target.value })}
              >
                <option value="">All colleges</option>
                {colleges.map(x => (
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
                  replace(i, {
                    university_id: g.university_id,
                    college_id: g.college_id,
                    department_id: e.target.value,
                  })
                }
              >
                <option value="">All departments</option>
                {departments.map(x => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>

            {programmes.length > 1 && (
              <label style={{ display: 'grid', gap: '.25rem', fontSize: '.82rem' }}>
                Programme
                <select
                  value={g.programme_id || ''}
                  onChange={e => replace(i, { ...g, programme_id: e.target.value, level: '' })}
                >
                  <option value="">All programmes</option>
                  {programmes.map(x => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label style={{ display: 'grid', gap: '.25rem', fontSize: '.82rem' }}>
              Level
              <select value={g.level || ''} onChange={e => replace(i, { ...g, level: e.target.value })}>
                <option value="">All levels</option>
                {(levels.length ? levels : ['100', '200', '300', '400', '500']).map(x => (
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
                Remove group
              </button>
            </div>
          </div>
        )
      })}

      {!isBroadcast && (
        <div className="campus-actions" style={{ marginTop: '.5rem' }}>
          <button
            type="button"
            className="onboarding-btn-secondary"
            disabled={!data || value.length >= 12}
            onClick={() => {
              if (!data?.universities.length) {
                setMessage('Add a university in Academic Structure first.')
                return
              }
              onChange([...value, { university_id: data.universities[0].id }])
            }}
          >
            + Add another academic group
          </button>
        </div>
      )}

      {message && <p role="status" style={{ fontSize: '.8rem', marginTop: '.4rem' }}>{message}</p>}
    </fieldset>
  )
}
