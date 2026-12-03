import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { blankProfile, readProfile, validSelection, type AcademicProfile, type AcademicResponse } from '../lib/academics'
import { campusFetch } from '../lib/campus-client'

const storageKey = 'melnest.academic-preferences.v1'
const save = (profile: AcademicProfile) => campusFetch('/api/academics', profile, 'PUT')

function remember(profile: AcademicProfile) {
  try { localStorage.setItem(storageKey, JSON.stringify(profile)) } catch { /* Cookie still restores server preferences. */ }
}

export default function AcademicPreferences({ onSaved }: { onSaved?: () => void }) {
  const [catalogue, setCatalogue] = useState<AcademicResponse | null>(null)
  const [profile, setProfile] = useState<AcademicProfile>({ ...blankProfile })
  const [saved, setSaved] = useState<AcademicProfile | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [attempt, setAttempt] = useState(0)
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
        let stored: AcademicProfile | null = null
        try { stored = readProfile(JSON.parse(localStorage.getItem(storageKey) || 'null')) } catch { /* First visit. */ }
        if (stored && validSelection(data, stored)) {
          await save(stored)
          if (!active) return
          current = stored
          setNotice('Your academic preferences have been restored.')
          handleSaved.current?.()
        }
      }
      setCatalogue(data)
      setSaved(current)
      if (current) remember(current)
      setProfile(current || { ...blankProfile, university_id: data.universities.length === 1 ? data.universities[0].id : '' })
    }
    load().catch(e => { if (active) setError(e.message || 'Could not load the academic catalogue.') })
    return () => { active = false }
  }, [attempt])

  function choose(field: keyof AcademicProfile, value: string) {
    setError('')
    setNotice('')
    const next = { ...profile }
    let reset = false
    for (const key of Object.keys(blankProfile) as (keyof AcademicProfile)[]) {
      if (key === field) { next[key] = value; reset = true }
      else if (reset) next[key] = ''
    }
    if (field === 'department_id') {
      const programmes = catalogue?.programmes.filter(p => p.department_id === value)
      if (programmes?.length === 1) next.programme_id = programmes[0].id
    }
    setProfile(next)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!catalogue || !validSelection(catalogue, profile)) return
    setBusy(true)
    setError('')
    try {
      await save(profile)
      remember(profile)
      setSaved(profile)
      setNotice('Academic preferences saved.')
      handleSaved.current?.()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save your preferences.') }
    finally { setBusy(false) }
  }

  async function importFile(file?: File) {
    if (!file || !catalogue) return
    setError('')
    try {
      if (file.size > 4096) throw new Error()
      const imported = readProfile(JSON.parse(await file.text()))
      if (!imported || !validSelection(catalogue, imported)) throw new Error()
      setProfile(imported)
      setNotice('Review the imported choices and save them on this device.')
    } catch { setError('Choose a valid MELNEST Campus preferences file with current academic choices.') }
  }

  function exportFile() {
    if (!saved) return
    const href = URL.createObjectURL(new Blob([JSON.stringify(saved)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = href
    link.download = 'melnest-campus-preferences.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }

  if (!catalogue) return <section className="campus-panel" aria-live="polite">
    {error ? <><p role="alert">{error}</p><button onClick={() => setAttempt(n => n + 1)}>Retry academic setup</button></> : <p>Loading academic choices…</p>}
  </section>

  const options = catalogue.programmes.filter(row => row.department_id === profile.department_id)
  const levels = catalogue.levels.filter(row => row.programme_id === profile.programme_id)
  return <section className="campus-panel">
    <h2>{saved ? 'Academic preferences' : 'Welcome to MELNEST Campus'}</h2>
    <p>{saved ? 'Update your academic group or current level.' : 'Choose your academic group to see relevant materials and campus updates.'}</p>
    <form onSubmit={submit}>
      {catalogue.universities.length === 1 ? <p>{catalogue.universities[0].name}</p> : <label>University
        <select required value={profile.university_id} onChange={e => choose('university_id', e.target.value)}>
          <option value="">Choose your university</option>
          {catalogue.universities.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>}
      <label>College
        <select required value={profile.college_id} disabled={!profile.university_id} onChange={e => choose('college_id', e.target.value)}>
          <option value="">Choose your college</option>
          {catalogue.colleges.filter(row => row.university_id === profile.university_id).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
      <label>Department
        <select required value={profile.department_id} disabled={!profile.college_id} onChange={e => choose('department_id', e.target.value)}>
          <option value="">Choose your department</option>
          {catalogue.departments.filter(row => row.college_id === profile.college_id).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
      {options.length > 1 && <label>Programme
        <select required value={profile.programme_id} onChange={e => choose('programme_id', e.target.value)}>
          <option value="">Choose your programme</option>
          {options.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>}
      {options.length === 1 && options[0].name !== catalogue.departments.find(row => row.id === profile.department_id)?.name && <p>Programme · {options[0].name}</p>}
      <label>Academic level
        <select required value={profile.level} disabled={!profile.programme_id} onChange={e => choose('level', e.target.value)}>
          <option value="">Choose your current level</option>
          {levels.map(row => <option key={row.level} value={row.level}>{row.level} level</option>)}
        </select></label>
      {profile.department_id && !options.length && <p>This department has no published programmes yet.</p>}
      {profile.programme_id && !levels.length && <p>Academic levels for this programme are pending confirmation.</p>}
      <button type="submit" disabled={busy || !validSelection(catalogue, profile)}>{busy ? 'Saving…' : 'Save academic preferences'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <details><summary>Transfer academic preferences</summary>
      <p>Save a copy of your academic choices for another browser. Clearing site data or using private browsing can remove your saved setup. Your messages and access grants stay private to this browser.</p>
      {saved && <button type="button" onClick={exportFile}>Download preferences</button>}
      <label htmlFor={fileId}>Import saved preferences</label>
      <input id={fileId} type="file" accept=".json,application/json" onChange={e => { void importFile(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} />
    </details>
  </section>
}
