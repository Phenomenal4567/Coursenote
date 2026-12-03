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
}: {
  value: Audience[]
  onChange: (next: Audience[]) => void
}) {
  const { data, error } = useCampus<Catalog>('/api/academics')
  const [message, setMessage] = useState('')

  function replace(i: number, group: Audience) {
    const cleaned = Object.fromEntries(Object.entries(group).filter(([, v]) => Boolean(v))) as Audience
    onChange(value.map((item, n) => (n === i ? cleaned : item)))
  }

  return (
    <fieldset style={{ border: '1px solid var(--border)', borderRadius: '.75rem', padding: '.9rem 1rem' }}>
      <legend style={{ padding: '0 .4rem', fontWeight: 650, fontSize: '.9rem' }}>Audience Targeting</legend>
      <p style={{ fontSize: '.83rem', color: 'var(--text2)', marginBottom: '.65rem' }}>
        {value.length
          ? `Targeted to: ${describeAudienceGroups(value, data as any)}`
          : 'All universities (visible platform-wide to everyone).'}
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
                className="btn-secondary"
                style={{ width: 'auto', padding: '.45rem .8rem', fontSize: '.78rem' }}
                onClick={() => onChange(value.filter((_, n) => n !== i))}
              >
                Remove group
              </button>
            </div>
          </div>
        )
      })}

      <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', marginTop: '.5rem' }}>
        <button
          type="button"
          className="btn-secondary"
          style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem' }}
          disabled={!data || value.length >= 12}
          onClick={() => {
            if (!data?.universities.length) {
              setMessage('Add a university in Academic Structure first.')
              return
            }
            onChange([...value, { university_id: data.universities[0].id }])
          }}
        >
          + Add academic group
        </button>

        {value.length > 0 && (
          <button
            type="button"
            className="btn-secondary"
            style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem' }}
            onClick={() => onChange([])}
          >
            Target all universities
          </button>
        )}
      </div>

      {message && <p role="status" style={{ fontSize: '.8rem', marginTop: '.4rem' }}>{message}</p>}
    </fieldset>
  )
}
