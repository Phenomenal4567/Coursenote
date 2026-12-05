import { useState, useRef, useEffect } from 'react'
import Head from 'next/head'
import { brand } from '../../lib/brand'
import Link from 'next/link'
import { GetServerSideProps } from 'next'
import { useRouter } from 'next/router'
import Navbar from '../../components/Navbar'
import AudienceGroups from '../../components/AudienceGroups'
import { supabaseAdmin, Course, AgendaItem } from '../../lib/supabase'
import type { Audience } from '../../lib/campus-api'
import { normalizeAudienceGroups } from '../../lib/targeting'
import { verifyAdminToken } from '../../lib/auth'
import {
  formatLagosDateTime,
  toLagosInputDateTime,
  lagosInputToISO,
  getEventStatus,
} from '../../lib/agenda'
import { AGENDA_CATEGORIES } from '../../lib/notice-types'

interface Props {
  homepageAlert: { message: string; enabled: boolean } | null
  courses: Course[]
  totalDownloads: number
  agendaItems: AgendaItem[]
}

export default function AdminDashboard({
  homepageAlert,
  courses: initialCourses,
  totalDownloads,
  agendaItems: initialAgendaItems,
}: Props) {
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<'courses' | 'agenda' | 'alert'>('courses')
  const [alertDraft, setAlertDraft] = useState(homepageAlert)
  const [savingAlert, setSavingAlert] = useState(false)
  const [unreadRequests, setUnreadRequests] = useState(0)

  useEffect(() => {
    fetch('/api/campus/help?admin=1&summary=1', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d?.unreadCount) setUnreadRequests(Number(d.unreadCount))
      })
      .catch(() => {})
  }, [])

  // Listen to url query or hash to switch tabs
  useEffect(() => {
    if (router.query.tab === 'alert' || window.location.hash === '#alert') {
      setActiveTab('alert')
    } else if (router.query.tab === 'agenda' || window.location.hash === '#agenda') {
      setActiveTab('agenda')
    } else if (router.query.tab === 'courses' || window.location.hash === '#courses') {
      setActiveTab('courses')
    }
  }, [router.query.tab])

  const [courses, setCourses] = useState<Course[]>(initialCourses)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [msg, setMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)

  const fileRef = useRef<HTMLInputElement>(null)

  const [form, setForm] = useState({
    title: '',
    course_code: '',
    level: '100',
    semester: '1st',
    description: '',
  })
  const [courseAudiences, setCourseAudiences] = useState<Audience[]>([{ university_id: 'lasustech' }])
  const [courseProtected, setCourseProtected] = useState(true)
  const [courseSearch, setCourseSearch] = useState('')
  const [courseLevelFilter, setCourseLevelFilter] = useState('')
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([])
  const [bulkBusy, setBulkBusy] = useState(false)

  // ─── AGENDA STATE ───────────────────────────────────────────────────────────
  const [agendaItems, setAgendaItems] = useState<AgendaItem[]>(initialAgendaItems)
  const [editingAgendaId, setEditingAgendaId] = useState<string | null>(null)
  const agendaCreateId = useRef('')
  const [agendaSaving, setAgendaSaving] = useState(false)
  const [uploadingAttachment, setUploadingAttachment] = useState(false)
  const [agendaForm, setAgendaForm] = useState({
    title: '',
    message: '',
    category: 'General information',
    priority: 'normal' as 'normal' | 'important' | 'urgent',
    publication_state: 'published' as 'published' | 'draft' | 'archived',
    event_date: '', // format: YYYY-MM-DDTHH:mm in Lagos time
    publish_at: '',
    expires_at: '',
    pinned: false,
    notify: false,
  })
  const [agendaAudiences, setAgendaAudiences] = useState<Audience[]>([])
  const [agendaAttachments, setAgendaAttachments] = useState<{ name: string; path?: string; url?: string }[]>([])
  const [linkDraft, setLinkDraft] = useState({ name: '', url: '' })

  function setField(k: string, v: string) {
    setForm(f => ({ ...f, [k]: v }))
  }

  function setAgendaField(k: string, v: string | boolean) {
    setAgendaForm(f => ({ ...f, [k]: v }))
  }

  function showMsg(text: string, type: 'success' | 'error' = 'success') {
    setMsg({ text, type })
    setTimeout(() => setMsg(null), 4500)
  }

  // ─── COURSE HANDLERS ────────────────────────────────────────────────────────
  async function handleUpload(e: React.FormEvent) {
    e.preventDefault()
    const file = fileRef.current?.files?.[0]

    if (!editingId && !file) return showMsg('Please select a PDF file.', 'error')
    if (file && !file.name.endsWith('.pdf')) return showMsg('Only PDF files allowed.', 'error')
    if (file && file.size > 50 * 1024 * 1024) return showMsg('File too large (max 50 MB).', 'error')

    setUploading(true)
    setUploadProgress(0)

    try {
      let file_path: string | null = null
      let file_size: number = 0

      if (file) {
        setUploadProgress(5)
        const urlRes = await fetch('/api/admin/create-upload-url', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ course_code: form.course_code, filename: file.name }),
        })
        if (!urlRes.ok) {
          const { error } = await urlRes.json()
          throw new Error(error ?? 'Failed to get upload URL')
        }
        const { signedUrl, path } = await urlRes.json()

        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest()
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable) {
              setUploadProgress(10 + Math.round((ev.loaded / ev.total) * 80))
            }
          }
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) resolve()
            else reject(new Error(`Storage upload failed (${xhr.status}): ${xhr.responseText}`))
          }
          xhr.onerror = () => reject(new Error('Network error during upload'))
          xhr.open('PUT', signedUrl)
          xhr.setRequestHeader('Content-Type', 'application/pdf')
          xhr.send(file)
        })

        file_path = path
        file_size = file.size
        setUploadProgress(92)
      }

      const saveRes = await fetch('/api/admin/save-course', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title,
          course_code: form.course_code,
          level: form.level,
          semester: form.semester,
          description: form.description,
          file_path,
          file_size,
          editingId,
          audiences: courseAudiences,
          protected: courseProtected,
        }),
      })
      if (!saveRes.ok) {
        const { error } = await saveRes.json()
        throw new Error(error ?? 'Failed to save course')
      }

      setUploadProgress(100)
      showMsg(editingId ? 'Course updated successfully!' : 'Course uploaded successfully!')
      setForm({ title: '', course_code: '', level: '100', semester: '1st', description: '' })
      setCourseAudiences([{ university_id: 'lasustech' }])
      setCourseProtected(true)
      setEditingId(null)
      if (fileRef.current) fileRef.current.value = ''

      router.replace(router.asPath)
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Upload failed'
      showMsg(message, 'error')
    } finally {
      setUploading(false)
      setUploadProgress(0)
    }
  }

  async function handleDelete(id: string, title: string) {
    if (!confirm(`Delete "${title}"? This cannot be undone.`)) return

    try {
      const res = await fetch(`/api/admin/delete?id=${id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      if (!res.ok) throw new Error((await res.json()).error)
      showMsg('Course deleted.')
      setCourses(c => c.filter(x => x.id !== id))
      setSelectedCourseIds(prev => prev.filter(x => x !== id))
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Delete failed'
      showMsg(message, 'error')
    }
  }

  async function runBulkCourses(action: 'protect' | 'exempt' | 'archive' | 'publish' | 'delete') {
    if (!selectedCourseIds.length) return
    if (
      action === 'delete' &&
      !confirm(`Permanently delete ${selectedCourseIds.length} selected course material(s) and their PDF files?`)
    ) {
      return
    }
    if (action === 'archive' && !confirm(`Archive ${selectedCourseIds.length} selected material(s)?`)) return
    setBulkBusy(true)
    try {
      const res = await fetch('/api/admin/bulk-courses', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ids: selectedCourseIds }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Bulk action failed')
      if (action === 'delete') {
        setCourses(prev => prev.filter(c => !selectedCourseIds.includes(c.id)))
      }
      setSelectedCourseIds([])
      showMsg(`Bulk "${action}" applied to ${data.count} course(s).`)
      if (action !== 'delete') router.replace(router.asPath)
    } catch (err: unknown) {
      showMsg(err instanceof Error ? err.message : 'Bulk action failed', 'error')
    } finally {
      setBulkBusy(false)
    }
  }

  function startEdit(c: Course) {
    setEditingId(c.id)
    setForm({
      title: c.title,
      course_code: c.course_code,
      level: c.level,
      semester: c.semester,
      description: c.description || '',
    })
    setCourseAudiences(normalizeAudienceGroups(c.audiences, c.audience ?? { university_id: 'lasustech' }))
    setCourseProtected(c.protected !== false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // ─── AGENDA HANDLERS ────────────────────────────────────────────────────────
  async function compressImageIfNeeded(file: File): Promise<{ blob: Blob; filename: string }> {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size <= 900 * 1024) {
      return { blob: file, filename: file.name }
    }
    try {
      const bitmap = await createImageBitmap(file)
      const maxDim = 1600
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return { blob: file, filename: file.name }
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const compressed = await new Promise<Blob | null>(resolve =>
        canvas.toBlob(resolve, 'image/jpeg', 0.82)
      )
      bitmap.close()
      if (compressed && compressed.size < file.size) {
        const base = file.name.replace(/\.[^.]+$/, '')
        return { blob: compressed, filename: `${base}.jpg` }
      }
    } catch {
      /* Fallback to original file if canvas compression is unavailable */
    }
    return { blob: file, filename: file.name }
  }

  async function handleAgendaFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return
    if (agendaAttachments.length + files.length > 8) {
      return showMsg('Maximum 8 attachments or links per agenda update.', 'error')
    }
    setUploadingAttachment(true)
    try {
      const added: { name: string; path: string }[] = []
      for (const rawFile of files) {
        const { blob, filename } = await compressImageIfNeeded(rawFile)
        const res = await fetch(`/api/admin/agenda-file?name=${encodeURIComponent(filename)}`, {
          method: 'POST',
          credentials: 'include',
          body: blob,
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || `Failed to upload ${filename}`)
        added.push({ name: data.name, path: data.path })
      }
      setAgendaAttachments(prev => [...prev, ...added])
      showMsg(`Attached ${added.length} file${added.length === 1 ? '' : 's'}.`)
    } catch (err: unknown) {
      showMsg(err instanceof Error ? err.message : 'Attachment upload failed', 'error')
    } finally {
      setUploadingAttachment(false)
    }
  }

  function addAgendaLink() {
    const name = linkDraft.name.trim()
    const url = linkDraft.url.trim()
    if (!name || !url) return showMsg('Enter both a link label and HTTPS URL.', 'error')
    if (!/^https:\/\//i.test(url)) return showMsg('External links must start with https://', 'error')
    if (agendaAttachments.length >= 8) return showMsg('Maximum 8 attachments or links allowed.', 'error')
    setAgendaAttachments(prev => [...prev, { name, url }])
    setLinkDraft({ name: '', url: '' })
  }

  function removeAgendaAttachment(index: number) {
    setAgendaAttachments(prev => prev.filter((_, i) => i !== index))
  }

  async function handleAgendaSubmit(e: React.FormEvent) {
    e.preventDefault()

    if (!agendaForm.title.trim()) {
      return showMsg('Title is required for agenda update.', 'error')
    }
    if (!agendaForm.message.trim()) {
      return showMsg('Message is required for agenda update.', 'error')
    }

    setAgendaSaving(true)

    try {
      const isoEvent = agendaForm.event_date ? lagosInputToISO(agendaForm.event_date) : null
      const isoPublish = agendaForm.publish_at ? lagosInputToISO(agendaForm.publish_at) : null
      const isoExpires = agendaForm.expires_at ? lagosInputToISO(agendaForm.expires_at) : null

      if (!editingAgendaId) agendaCreateId.current ||= crypto.randomUUID()
      const res = await fetch('/api/admin/agenda', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingAgendaId,
          createId: editingAgendaId ? undefined : agendaCreateId.current,
          title: agendaForm.title.trim(),
          message: agendaForm.message.trim(),
          category: agendaForm.category,
          priority: agendaForm.priority,
          publication_state: agendaForm.publication_state,
          event_date: isoEvent,
          publish_at: isoPublish,
          expires_at: isoExpires,
          pinned: agendaForm.pinned,
          audiences: agendaAudiences,
          attachments: agendaAttachments,
          notify: editingAgendaId ? agendaForm.notify : false,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save update')
      }

      if (editingAgendaId) {
        setAgendaItems(prev =>
          prev.map(item => (item.id === editingAgendaId ? data.item : item))
        )
        showMsg(
          agendaForm.notify
            ? 'Agenda update saved and notification queued!'
            : 'Agenda update saved successfully!'
        )
      } else {
        setAgendaItems(prev => [data.item, ...prev])
        showMsg(
          agendaForm.publication_state === 'draft'
            ? 'Agenda draft saved (no notifications sent).'
            : isoPublish && Date.parse(isoPublish) > Date.now()
            ? 'Agenda update scheduled!'
            : 'Agenda update published and notifications queued!'
        )
      }

      cancelAgendaEdit()
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save agenda update'
      showMsg(message, 'error')
    } finally {
      setAgendaSaving(false)
    }
  }

  function startAgendaEdit(item: AgendaItem) {
    setEditingAgendaId(item.id)
    setAgendaForm({
      title: item.title,
      message: item.message,
      category: item.category || 'General information',
      priority: item.priority || 'normal',
      publication_state: item.publication_state || 'published',
      event_date: toLagosInputDateTime(item.event_date),
      publish_at: toLagosInputDateTime(item.publish_at || null),
      expires_at: toLagosInputDateTime(item.expires_at || null),
      pinned: Boolean(item.pinned),
      notify: false,
    })
    setAgendaAudiences((item.audiences as Audience[]) || [])
    setAgendaAttachments(item.attachments || [])
    const formElem = document.getElementById('agenda-form-card')
    if (formElem) {
      formElem.scrollIntoView({ behavior: 'smooth' })
    }
  }

  function cancelAgendaEdit() {
    agendaCreateId.current = ''
    setEditingAgendaId(null)
    setAgendaForm({
      title: '',
      message: '',
      category: 'General information',
      priority: 'normal',
      publication_state: 'published',
      event_date: '',
      publish_at: '',
      expires_at: '',
      pinned: false,
      notify: false,
    })
    setAgendaAudiences([])
    setAgendaAttachments([])
    setLinkDraft({ name: '', url: '' })
  }

  async function handleAgendaDelete(id: string, title: string) {
    if (!confirm(`Delete update "${title}"?\n\nThis cannot be undone and will immediately remove it from the public School Agenda.`)) {
      return
    }

    try {
      const res = await fetch(`/api/admin/agenda?id=${id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to delete update')

      setAgendaItems(prev => prev.filter(item => item.id !== id))
      showMsg('Agenda update deleted successfully.')
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to delete update'
      showMsg(message, 'error')
    }
  }

  async function saveAlert(event: React.FormEvent) {
    event.preventDefault()
    if (!alertDraft || savingAlert) return
    setSavingAlert(true)
    try {
      const response = await fetch('/api/admin/homepage-alert', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(alertDraft),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not save the homepage alert.')
      setAlertDraft(data)
      showMsg(data.enabled ? 'Homepage alert saved and turned on.' : 'Homepage alert saved and turned off.')
    } catch (error) {
      showMsg(error instanceof Error ? error.message : 'Could not save the homepage alert.', 'error')
    } finally {
      setSavingAlert(false)
    }
  }

  async function handleLogout() {
    await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' })
    router.push('/admin')
  }

  const totalPDFs = courses.length
  const upcomingDeadlinesCount = agendaItems.filter(
    item => getEventStatus(item.event_date) === 'upcoming'
  ).length

  return (
    <>
      <Head>
        <title>{'Admin dashboard · ' + brand.name}</title>
      </Head>
      <Navbar />

      <div className="admin-layout">
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h1 style={{ fontFamily: 'Clash Display, sans-serif', fontSize: '1.6rem', fontWeight: 700 }}>
              {brand.name} — Admin Dashboard
            </h1>
            <p style={{ fontSize: '.85rem', color: 'var(--text2)', marginTop: '.2rem' }}>
              Manage course materials, campus agenda updates, and homepage alerts · {brand.attribution}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <Link
              href="/admin/overview"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>📊</span> Overview
            </Link>
            <Link
              href="/admin/help"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>🆘</span> Help &amp; Requests{unreadRequests > 0 ? ` (${unreadRequests})` : ''}
            </Link>
            <Link
              href="/admin/voice"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>💬</span> Student Voice
            </Link>
            <Link
              href="/admin/notifications"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>🔔</span> Notifications
            </Link>
            <Link
              href="/admin/ads"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>📢</span> Advertisements
            </Link>
            <Link
              href="/admin/academics"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>🎓</span> Academics
            </Link>
            <Link
              href="/admin/devices"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>📱</span> Devices
            </Link>
            <Link
              href="/admin/storage"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>💾</span> Storage
            </Link>
            <Link
              href="/admin/audit"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>🧾</span> Audit
            </Link>
            <Link
              href="/admin/settings"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>⚙️</span> Settings
            </Link>
            <Link
              href="/agenda"
              target="_blank"
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '.3rem' }}
            >
              <span>📅</span> Public Agenda ↗
            </Link>
            <button
              className="btn-secondary"
              style={{ width: 'auto', padding: '.45rem .85rem', fontSize: '.8rem' }}
              onClick={handleLogout}
            >
              Logout
            </button>
          </div>
        </div>

        {/* Alerts */}
        {msg && (
          <div className={`alert alert-${msg.type}`} style={{ marginBottom: '1.25rem' }}>
            {msg.type === 'success' ? '✅' : '⚠️'} {msg.text}
          </div>
        )}

        {/* Tab Navigation */}
        <nav className="admin-tab-nav" aria-label="Admin sections">
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'courses' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('courses')
              router.replace('/admin/dashboard#courses', undefined, { shallow: true })
            }}
          >
            📚 Course PDFs ({courses.length})
          </button>
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'agenda' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('agenda')
              router.replace('/admin/dashboard#agenda', undefined, { shallow: true })
            }}
          >
            📅 School Agenda ({agendaItems.length})
          </button>
          <button type="button" className={`admin-tab-btn ${activeTab === 'alert' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('alert')
              router.replace('/admin/dashboard#alert', undefined, { shallow: true })
            }}>
            Homepage alert
          </button>
        </nav>

        {/* Global Overview Stats */}
        <div className="stat-cards">
          <div className="stat-card">
            <div className="stat-num">{totalPDFs}</div>
            <div className="stat-label">Total PDFs</div>
          </div>
          <div className="stat-card">
            <div className="stat-num">{totalDownloads.toLocaleString()}</div>
            <div className="stat-label">Total Downloads</div>
          </div>
          <div className="stat-card">
            <div className="stat-num">{agendaItems.length}</div>
            <div className="stat-label">Agenda Updates</div>
          </div>
          <div className="stat-card">
            <div className="stat-num">{upcomingDeadlinesCount}</div>
            <div className="stat-label">Upcoming Deadlines</div>
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 1: COURSES MANAGEMENT
           ═══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'alert' && (
          <section className="admin-card">
            <h2>Homepage alert</h2>
            {alertDraft ? (
              <form onSubmit={saveAlert} className="form-group">
                <label htmlFor="alert-message">Alert message</label>
                <textarea id="alert-message" rows={4} maxLength={500} value={alertDraft.message}
                  required={alertDraft.enabled} disabled={savingAlert}
                  onChange={event => setAlertDraft({ ...alertDraft, message: event.target.value })} />
                <label>
                  <input type="checkbox" checked={alertDraft.enabled} disabled={savingAlert}
                    onChange={event => setAlertDraft({ ...alertDraft, enabled: event.target.checked })} />
                  {' '}Show alert on the homepage
                </label>
                <div>
                  <button className="btn-submit" type="submit"
                    disabled={savingAlert || (alertDraft.enabled && !alertDraft.message.trim())}>
                    {savingAlert ? 'Saving…' : 'Save alert'}
                  </button>
                </div>
              </form>
            ) : <p role="alert">Could not load the homepage alert. Check the database setup and reload.</p>}
          </section>
        )}
        {activeTab === 'courses' && (
          <>
            {/* Quick Link Banner to School Agenda */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'color-mix(in srgb, var(--accent) 8%, var(--surface))',
                border: '1px solid color-mix(in srgb, var(--accent2) 35%, var(--border))',
                borderRadius: '12px',
                padding: '1rem 1.25rem',
                marginBottom: '1.5rem',
                flexWrap: 'wrap',
                gap: '.75rem',
              }}
            >
              <div>
                <strong style={{ color: 'var(--text)', fontSize: '.95rem' }}>
                  📅 Looking for School Agenda?
                </strong>
                <p style={{ fontSize: '.82rem', color: 'var(--text2)', marginTop: '.15rem' }}>
                  Publish updates, edit lab deadlines, or delete announcements ({agendaItems.length} published).
                </p>
              </div>
              <button
                type="button"
                className="btn-submit"
                style={{ width: 'auto', padding: '.45rem 1rem', fontSize: '.82rem', marginTop: 0 }}
                onClick={() => {
                  setActiveTab('agenda')
                  router.replace('/admin/dashboard#agenda', undefined, { shallow: true })
                }}
              >
                Go to School Agenda →
              </button>
            </div>

            {/* Upload / Edit Form */}
            <div className="admin-card">

              <h2>
                📤 {editingId ? 'Edit Course' : 'Upload New Course'}
                {editingId && (
                  <button
                    className="btn-secondary"
                    style={{ width: 'auto', padding: '.3rem .8rem', fontSize: '.75rem', marginLeft: 'auto' }}
                    onClick={() => {
                      setEditingId(null)
                      setForm({ title: '', course_code: '', level: '100', semester: '1st', description: '' })
                      setCourseAudiences([{ university_id: 'lasustech' }])
                      setCourseProtected(true)
                    }}
                  >
                    Cancel Edit
                  </button>
                )}
              </h2>

              <form onSubmit={handleUpload}>
                <div className="form-grid">
                  <div className="form-group">
                    <label htmlFor="title">Course Title *</label>
                    <input
                      id="title"
                      type="text"
                      value={form.title}
                      onChange={e => setField('title', e.target.value)}
                      placeholder="e.g. Engineering Mathematics I"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="code">Course Code *</label>
                    <input
                      id="code"
                      type="text"
                      value={form.course_code}
                      onChange={e => setField('course_code', e.target.value)}
                      placeholder="e.g. ENG101"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="level">Level *</label>
                    <select id="level" value={form.level} onChange={e => setField('level', e.target.value)}>
                      {['100', '200', '300', '400', '500'].map(l => (
                        <option key={l} value={l}>
                          {l} Level
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label htmlFor="semester">Semester *</label>
                    <select id="semester" value={form.semester} onChange={e => setField('semester', e.target.value)}>
                      <option value="1st">1st Semester</option>
                      <option value="2nd">2nd Semester</option>
                    </select>
                  </div>
                  <div className="form-group full">
                    <label htmlFor="desc">Description (optional)</label>
                    <textarea
                      id="desc"
                      value={form.description}
                      onChange={e => setField('description', e.target.value)}
                      placeholder="Brief description of what's covered…"
                    />
                  </div>
                  <div className="form-group full">
                    <AudienceGroups value={courseAudiences} onChange={setCourseAudiences} />
                  </div>
                  <div className="form-group full">
                    <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem', fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={courseProtected}
                        onChange={e => setCourseProtected(e.target.checked)}
                      />
                      Require advertisement access before download (uncheck to exempt this file)
                    </label>
                  </div>
                  <div className="form-group full">
                    <label htmlFor="file">PDF File {editingId ? '(leave blank to keep existing)' : '*'}</label>
                    <input id="file" type="file" accept=".pdf" ref={fileRef} />
                    <div className={`progress-bar-wrap${uploading ? ' show' : ''}`}>
                      <div className="progress-bar" style={{ width: `${uploadProgress}%` }} />
                    </div>
                  </div>
                </div>

                <button className="btn-submit" type="submit" disabled={uploading} style={{ marginTop: '1rem' }}>
                  {uploading ? `Uploading… ${uploadProgress}%` : editingId ? '💾 Save Changes' : '📤 Upload Course'}
                </button>
              </form>
            </div>

            {/* Courses Table */}
            <div className="admin-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.6rem', marginBottom: '.85rem' }}>
                <h2 style={{ margin: 0 }}>📋 All Courses ({courses.length})</h2>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ width: 'auto', padding: '.4rem .85rem', fontSize: '.8rem' }}
                  onClick={() => {
                    window.location.href = '/api/admin/bulk-courses?export=csv'
                  }}
                >
                  ⬇ Export CSV
                </button>
              </div>

              {/* Search, Level Filter & Bulk Action Controls */}
              <div style={{ display: 'flex', gap: '.55rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '.85rem' }}>
                <input
                  type="search"
                  placeholder="Search by title or course code…"
                  value={courseSearch}
                  onChange={e => setCourseSearch(e.target.value)}
                  style={{ flex: '1 1 200px' }}
                  aria-label="Search uploaded courses"
                />
                <select
                  value={courseLevelFilter}
                  onChange={e => setCourseLevelFilter(e.target.value)}
                  aria-label="Filter uploaded courses by level"
                  style={{ width: 'auto' }}
                >
                  <option value="">All Levels</option>
                  {['100', '200', '300', '400', '500'].map(lv => (
                    <option key={lv} value={lv}>{lv} Level</option>
                  ))}
                </select>
              </div>

              {selectedCourseIds.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '.5rem',
                    flexWrap: 'wrap',
                    padding: '.65rem .85rem',
                    borderRadius: '10px',
                    background: 'color-mix(in srgb, var(--accent) 10%, var(--surface2))',
                    border: '1px solid var(--border)',
                    marginBottom: '.85rem',
                    fontSize: '.82rem',
                  }}
                >
                  <strong>{selectedCourseIds.length} selected:</strong>
                  <button type="button" className="btn-secondary" style={{ width: 'auto', padding: '.3rem .65rem', fontSize: '.76rem' }} disabled={bulkBusy} onClick={() => void runBulkCourses('exempt')}>
                    Exempt from Ads
                  </button>
                  <button type="button" className="btn-secondary" style={{ width: 'auto', padding: '.3rem .65rem', fontSize: '.76rem' }} disabled={bulkBusy} onClick={() => void runBulkCourses('protect')}>
                    Require Ads
                  </button>
                  <button type="button" className="btn-secondary" style={{ width: 'auto', padding: '.3rem .65rem', fontSize: '.76rem' }} disabled={bulkBusy} onClick={() => void runBulkCourses('archive')}>
                    Archive
                  </button>
                  <button type="button" className="btn-danger" disabled={bulkBusy} onClick={() => void runBulkCourses('delete')}>
                    Delete Selected
                  </button>
                  <button type="button" className="btn-secondary" style={{ width: 'auto', padding: '.3rem .65rem', fontSize: '.76rem' }} onClick={() => setSelectedCourseIds([])}>
                    Clear
                  </button>
                </div>
              )}

              {(() => {
                const qLower = courseSearch.trim().toLowerCase()
                const visibleCourses = courses.filter(c => {
                  if (courseLevelFilter && c.level !== courseLevelFilter) return false
                  if (qLower && !`${c.title} ${c.course_code}`.toLowerCase().includes(qLower)) return false
                  return true
                })
                const allSelected = visibleCourses.length > 0 && visibleCourses.every(c => selectedCourseIds.includes(c.id))
                return (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="admin-table courses-table">
                      <thead>
                        <tr>
                          <th style={{ width: 32 }}>
                            <input
                              type="checkbox"
                              aria-label="Select all visible courses"
                              checked={allSelected}
                              onChange={e =>
                                setSelectedCourseIds(e.target.checked ? visibleCourses.map(c => c.id) : [])
                              }
                            />
                          </th>
                          <th>Course</th>
                          <th>Code</th>
                          <th>Level</th>
                          <th>Sem</th>
                          <th>Size</th>
                          <th>Downloads</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleCourses.map(c => (
                          <tr key={c.id}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`Select ${c.title}`}
                                checked={selectedCourseIds.includes(c.id)}
                                onChange={e =>
                                  setSelectedCourseIds(prev =>
                                    e.target.checked ? [...prev, c.id] : prev.filter(x => x !== c.id)
                                  )
                                }
                              />
                            </td>
                            <td style={{ color: 'var(--text)', fontWeight: 500, maxWidth: 220 }}>
                              {c.title}
                              {c.protected === false && (
                                <span className="dash-uni-badge" style={{ marginLeft: '.45rem' }}>Ad-Free</span>
                              )}
                              {(() => {
                                const d = (Date.now() - new Date(c.created_at).getTime()) / 86400000
                                return d <= 7 ? (
                                  <span className="badge badge-new" style={{ marginLeft: '.5rem' }}>
                                    New
                                  </span>
                                ) : null
                              })()}
                            </td>
                            <td style={{ fontFamily: 'monospace', fontSize: '.8rem', color: 'var(--accent3)' }}>
                              {c.course_code}
                            </td>
                            <td>{c.level}L</td>
                            <td>{c.semester}</td>
                            <td>{c.file_size_label || '—'}</td>
                            <td style={{ color: 'var(--accent2)', fontWeight: 600 }}>{c.download_count}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '.4rem' }}>
                                <button className="btn-edit" onClick={() => startEdit(c)}>
                                  Edit
                                </button>
                                <button className="btn-danger" onClick={() => handleDelete(c.id, c.title)}>
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {visibleCourses.length === 0 && (
                      <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text3)', fontSize: '.85rem' }}>
                        No courses match the current filter.
                      </div>
                    )}
                  </div>
                )
              })()}
            </div>
          </>
        )}

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 2: SCHOOL AGENDA MANAGEMENT
           ═══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'agenda' && (
          <>
            {/* Publish / Edit Agenda Form */}
            <div
              className="admin-card"
              id="agenda-form-card"
              style={
                editingAgendaId
                  ? {
                      borderColor: 'var(--accent2)',
                      boxShadow: '0 0 20px var(--glow)',
                    }
                  : undefined
              }
            >
              <h2>
                {editingAgendaId ? '✏️ Edit School Update' : '📢 Publish School Update'}
                {editingAgendaId && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ width: 'auto', padding: '.3rem .8rem', fontSize: '.75rem', marginLeft: 'auto' }}
                    onClick={cancelAgendaEdit}
                  >
                    Cancel Edit
                  </button>
                )}
              </h2>

              {editingAgendaId && (
                <div
                  className="alert alert-success"
                  style={{
                    marginBottom: '1rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '.5rem',
                  }}
                >
                  <span>
                    ✏️ <strong>Editing Update:</strong> &ldquo;{agendaForm.title}&rdquo;
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ width: 'auto', padding: '.25rem .6rem', fontSize: '.75rem' }}
                    onClick={cancelAgendaEdit}
                  >
                    Cancel
                  </button>
                </div>
              )}


              <form onSubmit={handleAgendaSubmit}>
                <div className="form-grid">
                  <div className="form-group full">
                    <label htmlFor="agenda-title">Update Title *</label>
                    <input
                      id="agenda-title"
                      type="text"
                      value={agendaForm.title}
                      onChange={e => setAgendaField('title', e.target.value)}
                      placeholder="e.g. Applied Electricity practical submission"
                      required
                      maxLength={200}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="agenda-category">Category *</label>
                    <select
                      id="agenda-category"
                      value={agendaForm.category}
                      onChange={e => setAgendaField('category', e.target.value)}
                    >
                      {AGENDA_CATEGORIES.map(cat => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label htmlFor="agenda-priority">Priority</label>
                    <select
                      id="agenda-priority"
                      value={agendaForm.priority}
                      onChange={e => setAgendaField('priority', e.target.value)}
                    >
                      <option value="normal">Normal</option>
                      <option value="important">Important</option>
                      <option value="urgent">Urgent / Emergency</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label htmlFor="agenda-status">Publication Status</label>
                    <select
                      id="agenda-status"
                      value={agendaForm.publication_state}
                      onChange={e => setAgendaField('publication_state', e.target.value)}
                    >
                      <option value="published">Published (or Scheduled)</option>
                      <option value="draft">Draft (hidden, no notifications)</option>
                      <option value="archived">Archived (hidden from feed)</option>
                    </select>
                  </div>

                  <div className="form-group" style={{ justifyContent: 'center' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem', marginTop: '1.2rem' }}>
                      <input
                        type="checkbox"
                        checked={agendaForm.pinned}
                        onChange={e => setAgendaField('pinned', e.target.checked)}
                      />
                      Pin to top of Agenda &amp; Dashboard
                    </label>
                  </div>

                  <div className="form-group full">
                    <label htmlFor="agenda-datetime">
                      Event or Deadline Date &amp; Time (optional — Africa/Lagos WAT)
                    </label>
                    <div className="admin-datetime-group">
                      <input
                        id="agenda-datetime"
                        type="datetime-local"
                        value={agendaForm.event_date}
                        onChange={e => setAgendaField('event_date', e.target.value)}
                      />
                      {agendaForm.event_date && (
                        <button
                          type="button"
                          className="btn-clear-date"
                          onClick={() => setAgendaField('event_date', '')}
                          title="Remove event/deadline date"
                        >
                          Clear Date
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="form-group">
                    <label htmlFor="agenda-publish-at">Schedule Publication (WAT, optional)</label>
                    <input
                      id="agenda-publish-at"
                      type="datetime-local"
                      value={agendaForm.publish_at}
                      onChange={e => setAgendaField('publish_at', e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="agenda-expires-at">Expiration Date &amp; Time (WAT, optional)</label>
                    <input
                      id="agenda-expires-at"
                      type="datetime-local"
                      value={agendaForm.expires_at}
                      onChange={e => setAgendaField('expires_at', e.target.value)}
                    />
                  </div>

                  <div className="form-group full">
                    <label htmlFor="agenda-message">Message / Details *</label>
                    <textarea
                      id="agenda-message"
                      value={agendaForm.message}
                      onChange={e => setAgendaField('message', e.target.value)}
                      placeholder="Provide full details: location, instructions, required materials, submission guidelines…"
                      required
                      rows={5}
                      maxLength={5000}
                    />
                  </div>

                  <div className="form-group full">
                    <AudienceGroups value={agendaAudiences} onChange={setAgendaAudiences} />
                  </div>

                  {/* Attachments & External Links */}
                  <div className="form-group full">
                    <label htmlFor="agenda-files">
                      Attachments (PDF, Word, Excel, PNG, JPEG, WebP · up to 8 items · large images auto-compressed)
                    </label>
                    <input
                      id="agenda-files"
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp"
                      disabled={uploadingAttachment}
                      onChange={e => void handleAgendaFileUpload(e)}
                    />
                    {uploadingAttachment && (
                      <small style={{ color: 'var(--accent2)' }}>Uploading &amp; validating attachment…</small>
                    )}

                    <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', marginTop: '.65rem' }}>
                      <input
                        type="text"
                        placeholder="External link label (e.g. Exam Portal)"
                        value={linkDraft.name}
                        onChange={e => setLinkDraft(d => ({ ...d, name: e.target.value }))}
                        style={{ flex: '1 1 180px' }}
                      />
                      <input
                        type="url"
                        placeholder="https://…"
                        value={linkDraft.url}
                        onChange={e => setLinkDraft(d => ({ ...d, url: e.target.value }))}
                        style={{ flex: '2 1 220px' }}
                      />
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ width: 'auto', padding: '.45rem .85rem' }}
                        onClick={addAgendaLink}
                      >
                        + Add Link
                      </button>
                    </div>

                    {agendaAttachments.length > 0 && (
                      <ul style={{ listStyle: 'none', padding: 0, margin: '.65rem 0 0', display: 'grid', gap: '.4rem' }}>
                        {agendaAttachments.map((att, idx) => (
                          <li
                            key={`${att.path || att.url}-${idx}`}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '.5rem',
                              padding: '.45rem .65rem',
                              borderRadius: '8px',
                              border: '1px solid var(--border)',
                              background: 'var(--surface2)',
                              fontSize: '.82rem',
                            }}
                          >
                            <span>
                              {att.url ? '🔗' : '📎'} <strong>{att.name}</strong>
                              {att.url ? ` (${att.url})` : ''}
                            </span>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ width: 'auto', padding: '.2rem .55rem', fontSize: '.74rem' }}
                              onClick={() => removeAgendaAttachment(idx)}
                            >
                              Remove
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {editingAgendaId && (
                    <div className="form-group full">
                      <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem', fontWeight: 600 }}>
                        <input
                          type="checkbox"
                          checked={agendaForm.notify}
                          onChange={e => setAgendaField('notify', e.target.checked)}
                        />
                        Send a fresh notification to eligible students about this update (unchecked = silent edit)
                      </label>
                    </div>
                  )}
                </div>

                <button
                  className="btn-submit"
                  type="submit"
                  disabled={agendaSaving || uploadingAttachment}
                  style={{ marginTop: '1rem' }}
                >
                  {agendaSaving
                    ? 'Saving update…'
                    : editingAgendaId
                    ? '💾 Save Changes'
                    : agendaForm.publication_state === 'draft'
                    ? '📝 Save Draft'
                    : agendaForm.publish_at
                    ? '🗓️ Schedule Agenda Update'
                    : '📢 Publish to Agenda'}
                </button>
              </form>
            </div>

            {/* Published Agenda Updates Table */}
            <div className="admin-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '.5rem' }}>
                <h2>📅 Published School Updates ({agendaItems.length})</h2>
                <Link
                  href="/agenda"
                  target="_blank"
                  style={{ fontSize: '.8rem', color: 'var(--accent2)', textDecoration: 'none', fontWeight: 600 }}
                >
                  View live student page ↗
                </Link>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table className="admin-table admin-agenda-table">
                  <thead>
                    <tr>
                      <th style={{ minWidth: 200 }}>Title &amp; Message</th>
                      <th style={{ minWidth: 160 }}>Event / Deadline</th>
                      <th style={{ minWidth: 140 }}>Posted (WAT)</th>
                      <th style={{ minWidth: 140 }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agendaItems.map(item => {
                      const status = getEventStatus(item.event_date)

                      return (
                        <tr key={item.id}>
                          <td>
                            <div style={{ fontWeight: 600, color: 'var(--text)', marginBottom: '.25rem' }}>
                              {item.title}
                            </div>
                            <div
                              style={{
                                fontSize: '.8rem',
                                color: 'var(--text2)',
                                maxWidth: 360,
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {item.message}
                            </div>
                          </td>
                          <td>
                            {item.event_date ? (
                              <div>
                                <div style={{ fontSize: '.82rem', fontWeight: 500, color: 'var(--text)' }}>
                                  {formatLagosDateTime(item.event_date)}
                                </div>
                                <span
                                  className={`agenda-badge ${status}`}
                                  style={{ marginTop: '.3rem' }}
                                >
                                  {status === 'upcoming' ? '⏳ Upcoming' : 'Passed'}
                                </span>
                              </div>
                            ) : (
                              <span className="agenda-badge announcement">📢 Announcement</span>
                            )}
                          </td>
                          <td style={{ fontSize: '.8rem', color: 'var(--text3)' }}>
                            {formatLagosDateTime(item.created_at)}
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: '.4rem', alignItems: 'center' }}>
                              <button
                                type="button"
                                className="btn-edit"
                                onClick={() => startAgendaEdit(item)}
                                title="Edit this update"
                              >
                                ✏️ Edit
                              </button>
                              <button
                                type="button"
                                className="btn-danger"
                                onClick={() => handleAgendaDelete(item.id, item.title)}
                                title="Delete this update"
                              >
                                🗑️ Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>


                {agendaItems.length === 0 && (
                  <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text3)', fontSize: '.85rem' }}>
                    <div style={{ fontSize: '2rem', marginBottom: '.5rem' }}>📭</div>
                    No updates published yet. Publish your first school update using the form above.
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  )
}

export const getServerSideProps: GetServerSideProps = async ({ req }) => {
  const token = req.cookies?.admin_token
  if (!token || !verifyAdminToken(token)) {
    return { redirect: { destination: '/admin', permanent: false } }
  }

  try {
    const sb = supabaseAdmin()

    // Fetch courses
    const [{ data: courses }, { data: homepageAlert }] = await Promise.all([
      sb.from('courses').select('*').order('created_at', { ascending: false }),
      sb.from('homepage_alert').select('message, enabled').eq('id', 1).single(),
    ])

    // Fetch agenda items (newest first)
    let agendaItems: AgendaItem[] = []
    try {
      const { data: agendaData } = await sb
        .from('agenda_items')
        .select('*')
        .order('created_at', { ascending: false })
      if (agendaData) agendaItems = agendaData
    } catch {
      agendaItems = []
    }

    const totalDownloads = (courses || []).reduce(
      (sum: number, c: Course) => sum + (c.download_count || 0),
      0
    )

    return {
      props: {
        courses: courses || [],
        homepageAlert,
        totalDownloads,
        agendaItems,
      },
    }
  } catch {
    return {
      props: {
        courses: [],
        homepageAlert: null,
        totalDownloads: 0,
        agendaItems: [],
      },
    }
  }
}
