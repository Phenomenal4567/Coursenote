import { useMemo, useState } from 'react'
import BrandMark from './BrandMark'
import { brand } from '../lib/brand'
import {
  blankProfile,
  describeProfile,
  readProfile,
  resolveDefaultUniversity,
  validSelection,
  type AcademicCatalogue,
  type AcademicProfile,
} from '../lib/academics'
import { campusFetch } from '../lib/campus-client'

export const PREFERENCES_STORAGE_KEY = 'melnest.academic-preferences.v1'

export function persistLocalProfile(profile: AcademicProfile) {
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(profile))
  } catch {
    /* Server cookie & database still persist preferences. */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('campus:profile-updated', { detail: profile }))
  }
}

export function readLocalProfile(): AcademicProfile | null {
  try {
    return readProfile(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) || 'null'))
  } catch {
    return null
  }
}

interface Props {
  catalogue: AcademicCatalogue
  onComplete: (profile: AcademicProfile) => void
  onSkip?: () => void
}

type Step = 1 | 2 | 3 | 4 | 5

const STEP_LABELS: Record<Step, string> = {
  1: 'Welcome',
  2: 'College',
  3: 'Department',
  4: 'Level',
  5: 'Complete',
}

export default function OnboardingWizard({ catalogue, onComplete, onSkip }: Props) {
  const defaultUni = resolveDefaultUniversity(catalogue)
  const activeUnis = useMemo(
    () => catalogue.universities.filter(u => u.active !== false),
    [catalogue.universities]
  )

  const [step, setStep] = useState<Step>(1)
  const [draft, setDraft] = useState<AcademicProfile>({
    ...blankProfile,
    university_id: defaultUni,
  })
  const [deptSearch, setDeptSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Optional inline cross-device transfer on Step 1
  const [showTransfer, setShowTransfer] = useState(false)
  const [transferCode, setTransferCode] = useState('')
  const [redeeming, setRedeeming] = useState(false)

  const colleges = useMemo(
    () => catalogue.colleges.filter(c => c.university_id === draft.university_id),
    [catalogue.colleges, draft.university_id]
  )

  const departments = useMemo(() => {
    const q = deptSearch.trim().toLowerCase()
    return catalogue.departments
      .filter(d => d.college_id === draft.college_id)
      .filter(d => {
        if (!q) return true
        if (d.name.toLowerCase().includes(q)) return true
        return catalogue.programmes.some(
          p => p.department_id === d.id && p.name.toLowerCase().includes(q)
        )
      })
  }, [catalogue.departments, catalogue.programmes, draft.college_id, deptSearch])

  const deptProgrammes = useMemo(
    () => catalogue.programmes.filter(p => p.department_id === draft.department_id),
    [catalogue.programmes, draft.department_id]
  )

  const levels = useMemo(
    () =>
      catalogue.levels
        .filter(l => l.programme_id === draft.programme_id)
        .map(l => l.level)
        .sort((a, b) => Number(a) - Number(b)),
    [catalogue.levels, draft.programme_id]
  )

  const summary = useMemo(() => describeProfile(catalogue, draft), [catalogue, draft])

  function selectCollege(collegeId: string) {
    setError('')
    setDeptSearch('')
    setDraft(prev => ({
      ...prev,
      college_id: collegeId,
      department_id: '',
      programme_id: '',
      level: '',
    }))
    setStep(3)
  }

  function selectDepartment(departmentId: string) {
    setError('')
    const progs = catalogue.programmes.filter(p => p.department_id === departmentId)
    const singleProgId = progs.length === 1 ? progs[0].id : ''
    setDraft(prev => ({
      ...prev,
      department_id: departmentId,
      programme_id: singleProgId,
      level: '',
    }))
    if (singleProgId) {
      setStep(4)
    }
  }

  function selectProgramme(programmeId: string) {
    setError('')
    setDraft(prev => ({
      ...prev,
      programme_id: programmeId,
      level: '',
    }))
    setStep(4)
  }

  function selectLevel(level: string) {
    setError('')
    setDraft(prev => ({ ...prev, level }))
    setStep(5)
  }

  async function finishSetup() {
    if (!validSelection(catalogue, draft)) {
      setError('Please complete all academic selections before finishing setup.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const res = await campusFetch<{ profile: AcademicProfile }>('/api/academics', draft, 'PUT')
      persistLocalProfile(res.profile)
      onComplete(res.profile)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your setup. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  async function redeemTransfer(e: React.FormEvent) {
    e.preventDefault()
    if (!transferCode.trim()) return
    setRedeeming(true)
    setError('')
    try {
      const res = await campusFetch<{ profile: AcademicProfile }>('/api/campus/pair', {
        action: 'redeem',
        code: transferCode.trim(),
      })
      persistLocalProfile(res.profile)
      onComplete(res.profile)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not redeem transfer code.')
    } finally {
      setRedeeming(false)
    }
  }

  async function importBackupFile(file?: File) {
    if (!file) return
    setError('')
    try {
      if (file.size > 8192) throw new Error('File is too large.')
      const parsed = readProfile(JSON.parse(await file.text()))
      if (!parsed || !validSelection(catalogue, parsed)) {
        throw new Error('Invalid preferences backup file.')
      }
      setSaving(true)
      const res = await campusFetch<{ profile: AcademicProfile }>('/api/academics', parsed, 'PUT')
      persistLocalProfile(res.profile)
      onComplete(res.profile)
    } catch {
      setError('Choose a valid MELNEST Campus preferences JSON file.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="onboarding-shell" aria-labelledby="onboarding-heading">
      <div className="onboarding-card">
        {/* Step Progress Indicator */}
        <div className="onboarding-progress" role="navigation" aria-label="Onboarding steps">
          <div className="onboarding-steps-row">
            {([1, 2, 3, 4, 5] as Step[]).map(s => (
              <div
                key={s}
                className={`onboarding-step-dot${s === step ? ' active' : s < step ? ' done' : ''}`}
                aria-current={s === step ? 'step' : undefined}
              >
                <span className="onboarding-step-num">{s < step ? '✓' : s}</span>
                <span className="onboarding-step-lbl">{STEP_LABELS[s]}</span>
              </div>
            ))}
          </div>
          <div className="onboarding-bar-track" aria-hidden="true">
            <div className="onboarding-bar-fill" style={{ width: `${(step / 5) * 100}%` }} />
          </div>
        </div>

        {error && (
          <div className="onboarding-error" role="alert">
            {error}
          </div>
        )}

        {/* STEP 1: WELCOME */}
        {step === 1 && (
          <div className="onboarding-body">
            <div className="onboarding-brand-row">
              <BrandMark />
            </div>
            <h1 id="onboarding-heading" className="onboarding-title">
              Welcome to {brand.name}
            </h1>
            <p className="onboarding-tagline">{brand.tagline}</p>
            <p className="onboarding-desc">
              {brand.statement} Set up your academic group in seconds so we can show course materials,
              announcements, and deadlines tailored to your department and level.
            </p>

            {activeUnis.length === 1 ? (
              <div className="onboarding-uni-pill" aria-label="Selected university">
                <span className="onboarding-uni-badge">Institution</span>
                <strong>{activeUnis[0].name}</strong>
              </div>
            ) : (
              <label className="onboarding-field-label">
                Select your institution
                <select
                  value={draft.university_id}
                  onChange={e =>
                    setDraft({
                      ...blankProfile,
                      university_id: e.target.value,
                    })
                  }
                >
                  <option value="">Choose institution</option>
                  {activeUnis.map(u => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <p className="onboarding-privacy-note">
              🔒 <strong>100% Account-Free:</strong> No name, email, password, phone number, or matriculation number required.
            </p>

            <div className="onboarding-cta-stack">
              <button
                type="button"
                className="onboarding-btn-primary"
                disabled={!draft.university_id}
                onClick={() => setStep(2)}
              >
                Choose My College →
              </button>

              <div className="onboarding-secondary-links">
                <button
                  type="button"
                  className="onboarding-link-btn"
                  onClick={() => setShowTransfer(v => !v)}
                >
                  {showTransfer ? 'Hide device transfer' : 'Transfer from another device'}
                </button>
                {onSkip && (
                  <button type="button" className="onboarding-link-btn" onClick={onSkip}>
                    Browse all materials first
                  </button>
                )}
              </div>
            </div>

            {showTransfer && (
              <div className="onboarding-transfer-box">
                <h2>Restore from another device</h2>
                <p>Enter an 8-character transfer code generated in Settings on your other device, or import a saved preferences file.</p>
                <form onSubmit={redeemTransfer} className="onboarding-transfer-form">
                  <input
                    type="text"
                    placeholder="e.g. ABCD-2345"
                    value={transferCode}
                    onChange={e => setTransferCode(e.target.value)}
                    maxLength={12}
                    aria-label="8-character transfer code"
                  />
                  <button type="submit" className="onboarding-btn-secondary" disabled={redeeming || !transferCode.trim()}>
                    {redeeming ? 'Restoring…' : 'Apply Code'}
                  </button>
                </form>
                <label className="onboarding-file-import">
                  <span>Or import preferences JSON file</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={e => {
                      void importBackupFile(e.currentTarget.files?.[0])
                      e.currentTarget.value = ''
                    }}
                  />
                </label>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: SELECT COLLEGE */}
        {step === 2 && (
          <div className="onboarding-body">
            <p className="onboarding-eyebrow">Step 2 of 5 · {summary.universityShort || 'LASUSTECH'}</p>
            <h1 id="onboarding-heading" className="onboarding-title">
              Select your college
            </h1>
            <p className="onboarding-desc">Choose your academic college to see its verified departments.</p>

            <div className="onboarding-choice-grid">
              {colleges.map(college => {
                const deptCount = catalogue.departments.filter(d => d.college_id === college.id).length
                const selected = draft.college_id === college.id
                return (
                  <button
                    key={college.id}
                    type="button"
                    className={`onboarding-choice-card${selected ? ' selected' : ''}`}
                    onClick={() => selectCollege(college.id)}
                  >
                    <div className="onboarding-choice-top">
                      {college.code && <span className="onboarding-code-pill">{college.code}</span>}
                      <span className="onboarding-count-meta">{deptCount} departments</span>
                    </div>
                    <strong className="onboarding-choice-name">{college.name}</strong>
                  </button>
                )
              })}
            </div>

            <div className="onboarding-nav-row">
              <button type="button" className="onboarding-btn-secondary" onClick={() => setStep(1)}>
                ← Back
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: SELECT DEPARTMENT OR PROGRAMME */}
        {step === 3 && (
          <div className="onboarding-body">
            <p className="onboarding-eyebrow">
              Step 3 of 5 · {summary.collegeCode || summary.college}
            </p>
            <h1 id="onboarding-heading" className="onboarding-title">
              Select your department
            </h1>
            <p className="onboarding-desc">
              Choose your department. Where a department offers multiple degree programmes, you&apos;ll pick your programme below.
            </p>

            <input
              type="search"
              className="onboarding-search"
              placeholder="Filter departments or programmes…"
              value={deptSearch}
              onChange={e => setDeptSearch(e.target.value)}
              aria-label="Filter departments"
            />

            <div className="onboarding-dept-list" role="listbox" aria-label="Departments">
              {departments.length === 0 ? (
                <p className="campus-muted">No matching departments in {summary.college}.</p>
              ) : (
                departments.map(dept => {
                  const progs = catalogue.programmes.filter(p => p.department_id === dept.id)
                  const selected = draft.department_id === dept.id
                  const singleDiffers = progs.length === 1 && progs[0].name !== dept.name
                  return (
                    <div key={dept.id} className={`onboarding-dept-item${selected ? ' selected' : ''}`}>
                      <button
                        type="button"
                        className="onboarding-dept-btn"
                        onClick={() => selectDepartment(dept.id)}
                      >
                        <div>
                          <strong>{dept.name}</strong>
                          {singleDiffers && (
                            <span className="onboarding-dept-sub">
                              Programme: {progs[0].degree ? `${progs[0].degree} ` : ''}{progs[0].name}
                            </span>
                          )}
                          {progs.length > 1 && (
                            <span className="onboarding-dept-sub">
                              {progs.length} programmes: {progs.map(p => p.name).join(' · ')}
                            </span>
                          )}
                        </div>
                        <span aria-hidden="true" className="onboarding-chevron">→</span>
                      </button>

                      {selected && progs.length > 1 && (
                        <div className="onboarding-prog-subbox">
                          <p className="onboarding-prog-prompt">Select your degree programme:</p>
                          <div className="onboarding-prog-pills">
                            {progs.map(prog => (
                              <button
                                key={prog.id}
                                type="button"
                                className={`onboarding-prog-btn${draft.programme_id === prog.id ? ' selected' : ''}`}
                                onClick={() => selectProgramme(prog.id)}
                              >
                                {prog.degree ? `${prog.degree} ` : ''}{prog.name} →
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>

            <div className="onboarding-nav-row">
              <button type="button" className="onboarding-btn-secondary" onClick={() => setStep(2)}>
                ← Change college
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: SELECT ACADEMIC LEVEL */}
        {step === 4 && (
          <div className="onboarding-body">
            <p className="onboarding-eyebrow">
              Step 4 of 5 · {summary.department}
            </p>
            <h1 id="onboarding-heading" className="onboarding-title">
              Select your academic level
            </h1>
            <p className="onboarding-desc">
              Choose your current level in <strong>{summary.programme}</strong>. You can update your level anytime in Settings.
            </p>

            <div className="onboarding-level-grid">
              {levels.map(lvl => (
                <button
                  key={lvl}
                  type="button"
                  className={`onboarding-level-card${draft.level === lvl ? ' selected' : ''}`}
                  onClick={() => selectLevel(lvl)}
                >
                  <strong>{lvl} Level</strong>
                  <span>{lvl === '100' ? 'First year' : lvl === '500' ? 'Fifth year' : `${lvl[0]}00L undergraduate`}</span>
                </button>
              ))}
            </div>

            <div className="onboarding-nav-row">
              <button type="button" className="onboarding-btn-secondary" onClick={() => setStep(3)}>
                ← Change department
              </button>
            </div>
          </div>
        )}

        {/* STEP 5: COMPLETE SETUP */}
        {step === 5 && (
          <div className="onboarding-body">
            <p className="onboarding-eyebrow">Step 5 of 5 · Ready</p>
            <h1 id="onboarding-heading" className="onboarding-title">
              Complete setup
            </h1>
            <p className="onboarding-desc">
              Confirm your academic profile below. Your preferences will be saved automatically on this device.
            </p>

            <dl className="onboarding-summary-card">
              <div className="onboarding-summary-row">
                <div>
                  <dt>University</dt>
                  <dd>{summary.university}</dd>
                </div>
                {activeUnis.length > 1 && (
                  <button type="button" className="onboarding-edit-link" onClick={() => setStep(1)}>
                    Change
                  </button>
                )}
              </div>
              <div className="onboarding-summary-row">
                <div>
                  <dt>College</dt>
                  <dd>{summary.college}{summary.collegeCode ? ` (${summary.collegeCode})` : ''}</dd>
                </div>
                <button type="button" className="onboarding-edit-link" onClick={() => setStep(2)}>
                  Change
                </button>
              </div>
              <div className="onboarding-summary-row">
                <div>
                  <dt>Department &amp; Programme</dt>
                  <dd>
                    {summary.department}
                    {summary.programme && summary.programme !== summary.department
                      ? ` — ${summary.degree ? summary.degree + ' ' : ''}${summary.programme}`
                      : summary.degree
                      ? ` (${summary.degree})`
                      : ''}
                  </dd>
                </div>
                <button type="button" className="onboarding-edit-link" onClick={() => setStep(3)}>
                  Change
                </button>
              </div>
              <div className="onboarding-summary-row">
                <div>
                  <dt>Academic Level</dt>
                  <dd>{summary.level} Level</dd>
                </div>
                <button type="button" className="onboarding-edit-link" onClick={() => setStep(4)}>
                  Change
                </button>
              </div>
            </dl>

            <div className="onboarding-cta-stack">
              <button
                type="button"
                className="onboarding-btn-primary"
                disabled={saving}
                onClick={finishSetup}
              >
                {saving ? 'Saving your preferences…' : 'Enter MELNEST Campus →'}
              </button>
              <button
                type="button"
                className="onboarding-btn-secondary"
                disabled={saving}
                onClick={() => setStep(4)}
              >
                ← Back
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
