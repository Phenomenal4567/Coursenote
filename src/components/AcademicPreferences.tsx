import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  blankProfile,
  describeProfile,
  readProfile,
  resolveDefaultUniversity,
  validSelection,
  type AcademicProfile,
  type AcademicResponse,
} from '../lib/academics'
import { campusFetch } from '../lib/campus-client'
import { persistLocalProfile, readLocalProfile } from './OnboardingWizard'

const saveProfile = (profile: AcademicProfile) =>
  campusFetch<{ profile: AcademicProfile }>('/api/academics', profile, 'PUT')

export default function AcademicPreferences({ onSaved }: { onSaved?: (profile: AcademicProfile) => void }) {
  const [catalogue, setCatalogue] = useState<AcademicResponse | null>(null)
  const [profile, setProfile] = useState<AcademicProfile>({ ...blankProfile })
  const [saved, setSaved] = useState<AcademicProfile | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [attempt, setAttempt] = useState(0)

  // Cross-device transfer state
  const [generatedCode, setGeneratedCode] = useState<{ code: string; expiresAt: string } | null>(null)
  const [codeCopied, setCodeCopied] = useState(false)
  const [redeemInput, setRedeemInput] = useState('')
  const [transferBusy, setTransferBusy] = useState(false)

  const fileId = useId()
  const handleSaved = useRef(onSaved)
  handleSaved.current = onSaved

  useEffect(() => {
    let active = true
    setError('')
    async function load() {
      const data = await campusFetch<AcademicResponse>('/api/academics')
      if (!active) return
      let current = data.profile
      if (!current) {
        const stored = readLocalProfile()
        if (stored && validSelection(data, stored)) {
          const restored = await saveProfile(stored)
          if (!active) return
          current = restored.profile
          setNotice('Your saved academic preferences were restored automatically.')
          handleSaved.current?.(current)
        }
      }
      setCatalogue(data)
      setSaved(current)
      if (current) persistLocalProfile(current)
      setProfile(
        current || {
          ...blankProfile,
          university_id: resolveDefaultUniversity(data),
        }
      )
    }
    load().catch(e => {
      if (active) setError(e.message || 'Could not load the academic catalogue.')
    })
    return () => {
      active = false
    }
  }, [attempt])

  function choose(field: keyof AcademicProfile, value: string) {
    setError('')
    setNotice('')
    const next = { ...profile }
    const previousLevel = profile.level

    let reset = false
    for (const key of Object.keys(blankProfile) as (keyof AcademicProfile)[]) {
      if (key === field) {
        next[key] = value
        reset = true
      } else if (reset) {
        next[key] = ''
      }
    }

    if (field === 'department_id') {
      const programmes = catalogue?.programmes.filter(p => p.department_id === value) || []
      if (programmes.length === 1) {
        next.programme_id = programmes[0].id
        // Preserve existing level if still valid for the new programme
        if (previousLevel && catalogue?.levels.some(l => l.programme_id === programmes[0].id && l.level === previousLevel)) {
          next.level = previousLevel
        }
      }
    } else if (field === 'programme_id') {
      if (previousLevel && catalogue?.levels.some(l => l.programme_id === value && l.level === previousLevel)) {
        next.level = previousLevel
      }
    }

    setProfile(next)
  }

  async function quickUpdateLevel(newLevel: string) {
    if (!catalogue || !saved || saved.level === newLevel || busy) return
    const next = { ...saved, level: newLevel }
    if (!validSelection(catalogue, next)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await saveProfile(next)
      persistLocalProfile(res.profile)
      setSaved(res.profile)
      setProfile(res.profile)
      setNotice(`Academic level updated to ${newLevel} Level. Your existing bookmarks and activity remain intact.`)
      handleSaved.current?.(res.profile)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update academic level.')
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!catalogue || !validSelection(catalogue, profile)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await saveProfile(profile)
      persistLocalProfile(res.profile)
      setSaved(res.profile)
      setGeneratedCode(null)
      setNotice('Academic preferences saved. Existing device history and saved data remain intact.')
      handleSaved.current?.(res.profile)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your preferences.')
    } finally {
      setBusy(false)
    }
  }

  async function generateTransferCode() {
    if (!saved || transferBusy) return
    setTransferBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await campusFetch<{ code: string; expiresAt: string }>('/api/campus/pair', {
        action: 'create',
        profile: saved,
      })
      setGeneratedCode(res)
      setCodeCopied(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create transfer code.')
    } finally {
      setTransferBusy(false)
    }
  }

  async function copyTransferCode() {
    if (!generatedCode) return
    try {
      await navigator.clipboard.writeText(generatedCode.code)
      setCodeCopied(true)
      setTimeout(() => setCodeCopied(false), 2500)
    } catch {
      /* Code is visible for manual entry. */
    }
  }

  async function handleRedeemCode(event: FormEvent) {
    event.preventDefault()
    if (!redeemInput.trim() || transferBusy) return
    setTransferBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await campusFetch<{ profile: AcademicProfile }>('/api/campus/pair', {
        action: 'redeem',
        code: redeemInput.trim(),
      })
      persistLocalProfile(res.profile)
      setSaved(res.profile)
      setProfile(res.profile)
      setRedeemInput('')
      setNotice('Academic preferences transferred and saved on this device!')
      handleSaved.current?.(res.profile)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not redeem transfer code.')
    } finally {
      setTransferBusy(false)
    }
  }

  async function importFile(file?: File) {
    if (!file || !catalogue) return
    setError('')
    setNotice('')
    try {
      if (file.size > 8192) throw new Error()
      const imported = readProfile(JSON.parse(await file.text()))
      if (!imported || !validSelection(catalogue, imported)) throw new Error()
      setProfile(imported)
      setNotice('Backup loaded — click "Save academic preferences" to apply it on this device.')
    } catch {
      setError('Choose a valid MELNEST Campus preferences JSON file with active academic choices.')
    }
  }

  function exportFile() {
    if (!saved) return
    const href = URL.createObjectURL(new Blob([JSON.stringify(saved, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = href
    link.download = 'melnest-campus-preferences.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }

  if (!catalogue) {
    return (
      <section className="campus-panel" aria-live="polite">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button type="button" onClick={() => setAttempt(n => n + 1)}>
              Retry loading preferences
            </button>
          </>
        ) : (
          <p>Loading academic choices…</p>
        )}
      </section>
    )
  }

  const savedSummary = describeProfile(catalogue, saved)
  const savedLevels = saved
    ? catalogue.levels
        .filter(l => l.programme_id === saved.programme_id)
        .map(l => l.level)
        .sort((a, b) => Number(a) - Number(b))
    : []

  const options = catalogue.programmes.filter(row => row.department_id === profile.department_id)
  const levels = catalogue.levels
    .filter(row => row.programme_id === profile.programme_id)
    .sort((a, b) => Number(a.level) - Number(b.level))

  return (
    <div className="campus-grid">
      <section className="campus-panel">
        <h2>{saved ? 'Current academic profile' : 'Set up your academic profile'}</h2>
        {saved ? (
          <div className="pref-current-summary">
            <p className="pref-summary-badge">{savedSummary.universityShort || savedSummary.university}</p>
            <strong>{savedSummary.department}</strong>
            {savedSummary.programme && savedSummary.programme !== savedSummary.department && (
              <p className="campus-muted">Programme: {savedSummary.programme}</p>
            )}
            <p className="campus-muted">{savedSummary.college} · {savedSummary.level} Level</p>

            {savedLevels.length > 1 && (
              <div className="pref-quick-levels">
                <span>Quick level update (keeps your department):</span>
                <div className="campus-actions">
                  {savedLevels.map(lv => (
                    <button
                      key={lv}
                      type="button"
                      className={saved.level === lv ? 'primary' : ''}
                      disabled={busy || saved.level === lv}
                      onClick={() => void quickUpdateLevel(lv)}
                    >
                      {lv}L
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <p>Choose your college, department, and level so MELNEST Campus shows materials relevant to you.</p>
        )}

        <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '1rem 0' }} />

        <h3>{saved ? 'Change department or academic group' : 'Academic selection'}</h3>
        <form onSubmit={submit}>
          {catalogue.universities.length === 1 ? (
            <p>
              <strong>Institution:</strong> {catalogue.universities[0].name}
            </p>
          ) : (
            <label>
              University
              <select required value={profile.university_id} onChange={e => choose('university_id', e.target.value)}>
                <option value="">Choose your university</option>
                {catalogue.universities.map(row => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label>
            College
            <select
              required
              value={profile.college_id}
              disabled={!profile.university_id}
              onChange={e => choose('college_id', e.target.value)}
            >
              <option value="">Choose your college</option>
              {catalogue.colleges
                .filter(row => row.university_id === profile.university_id)
                .map(row => (
                  <option key={row.id} value={row.id}>
                    {row.name}{row.code ? ` (${row.code})` : ''}
                  </option>
                ))}
            </select>
          </label>

          <label>
            Department
            <select
              required
              value={profile.department_id}
              disabled={!profile.college_id}
              onChange={e => choose('department_id', e.target.value)}
            >
              <option value="">Choose your department</option>
              {catalogue.departments
                .filter(row => row.college_id === profile.college_id)
                .map(row => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
            </select>
          </label>

          {options.length > 1 && (
            <label>
              Programme
              <select required value={profile.programme_id} onChange={e => choose('programme_id', e.target.value)}>
                <option value="">Choose your programme</option>
                {options.map(row => (
                  <option key={row.id} value={row.id}>
                    {row.degree ? `${row.degree} ` : ''}{row.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {options.length === 1 &&
            options[0].name !== catalogue.departments.find(row => row.id === profile.department_id)?.name && (
              <p className="campus-muted">
                Programme · {options[0].degree ? `${options[0].degree} ` : ''}{options[0].name}
              </p>
            )}

          <label>
            Academic level
            <select
              required
              value={profile.level}
              disabled={!profile.programme_id}
              onChange={e => choose('level', e.target.value)}
            >
              <option value="">Choose your current level</option>
              {levels.map(row => (
                <option key={row.level} value={row.level}>
                  {row.level} Level
                </option>
              ))}
            </select>
          </label>

          <button type="submit" disabled={busy || !validSelection(catalogue, profile)}>
            {busy ? 'Saving…' : 'Save academic preferences'}
          </button>
        </form>

        {error && <p role="alert" style={{ marginTop: '.75rem' }}>{error}</p>}
        {notice && <p role="status" style={{ marginTop: '.75rem', color: 'var(--success)', fontWeight: 500 }}>{notice}</p>}
      </section>

      <section className="campus-panel">
        <h2>Multi-device preference transfer</h2>
        <p>
          Using both a phone and a laptop? Transfer your academic preferences securely without creating an account.
        </p>

        {saved && (
          <div className="campus-row">
            <h3>Option 1: Generate a 15-minute transfer code</h3>
            <p className="campus-muted">
              Enter this code on your other device to copy your academic selections immediately.
            </p>
            {generatedCode ? (
              <div className="pref-code-display">
                <code className="pref-code-value">{generatedCode.code}</code>
                <div className="campus-actions">
                  <button type="button" onClick={() => void copyTransferCode()}>
                    {codeCopied ? 'Copied!' : 'Copy code'}
                  </button>
                  <button type="button" disabled={transferBusy} onClick={() => void generateTransferCode()}>
                    New code
                  </button>
                </div>
                <small>
                  Valid until {new Date(generatedCode.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </small>
              </div>
            ) : (
              <button type="button" disabled={transferBusy} onClick={() => void generateTransferCode()}>
                {transferBusy ? 'Generating…' : 'Generate transfer code'}
              </button>
            )}
          </div>
        )}

        <div className="campus-row">
          <h3>Option 2: Enter a code from another device</h3>
          <form onSubmit={handleRedeemCode}>
            <label>
              8-character transfer code
              <input
                type="text"
                placeholder="ABCD-2345"
                value={redeemInput}
                onChange={e => setRedeemInput(e.target.value)}
                maxLength={12}
              />
            </label>
            <button type="submit" disabled={transferBusy || !redeemInput.trim()}>
              {transferBusy ? 'Applying…' : 'Apply transfer code'}
            </button>
          </form>
        </div>

        <div className="campus-row">
          <h3>Option 3: Offline backup file (.json)</h3>
          <p className="campus-muted">
            Clearing browser cookies/site data or using private browsing resets anonymous device preferences unless you restore from a code or backup file.
          </p>
          <div className="campus-actions">
            {saved && (
              <button type="button" onClick={exportFile}>
                Download backup (.json)
              </button>
            )}
          </div>
          <label htmlFor={fileId} style={{ marginTop: '.65rem' }}>
            Import saved preferences file
            <input
              id={fileId}
              type="file"
              accept=".json,application/json"
              onChange={e => {
                void importFile(e.currentTarget.files?.[0])
                e.currentTarget.value = ''
              }}
            />
          </label>
        </div>
      </section>
    </div>
  )
}
