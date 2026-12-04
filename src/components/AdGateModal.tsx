import { useEffect, useRef, useState } from 'react'
import {
  formatDurationMinutes,
  TASK_KIND_LABELS,
  type CampaignTask,
  type UnifiedAccessState,
} from '../lib/campaigns'

const LEGACY_FLYER = '/easeflow-flyer.jpg'
const AWAY_KEY = 'cn_share_away'
const LEGACY_WRITE_UP = `YOUR BUSINESS DESERVES EASEFLOW! 🚀

Stop stressing over invoices and receipts.

With EaseFlow, you can:
✅ Create professional invoices and receipts
✅ Manage customers effortlessly
✅ Track payments
✅ Keep your business organised

Spend less time on paperwork and more time growing your business.

Try EaseFlow today!
🌐 https://www.easeflow.com.ng

EaseFlow — Simplifying the way you do business.`

interface Props {
  access: UnifiedAccessState | null
  onClose: () => void
  onClaim: (access: UnifiedAccessState) => void
  previewOnly?: boolean
}

export default function AdGateModal({ access, onClose, onClaim, previewOnly = false }: Props) {
  if (access?.mode === 'campaign' && access.campaign) {
    return (
      <CampaignGateDialog
        access={access}
        onClose={onClose}
        onClaim={onClaim}
        previewOnly={previewOnly}
      />
    )
  }

  return (
    <LegacyEaseFlowDialog
      initialStep={access?.step ?? 'copy'}
      onClose={onClose}
      onClaim={onClaim}
    />
  )
}

function CampaignGateDialog({
  access,
  onClose,
  onClaim,
  previewOnly,
}: {
  access: UnifiedAccessState
  onClose: () => void
  onClaim: (next: UnifiedAccessState) => void
  previewOnly: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const campaign = access.campaign!
  const [completed, setCompleted] = useState<string[]>(access.completedTaskIds || [])
  const [busyTask, setBusyTask] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState('')
  const [manualCopyId, setManualCopyId] = useState<string | null>(null)
  const impressionSent = useRef(false)

  useEffect(() => {
    const modal = dialog.current
    if (!modal) return
    if (!modal.open) modal.showModal()
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      if (modal.open) modal.close()
      document.body.style.overflow = prevOverflow
    }
  }, [])

  useEffect(() => {
    if (previewOnly || impressionSent.current) return
    impressionSent.current = true
    void fetch('/api/campus/campaign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'impression',
        campaignId: campaign.id,
        revision: campaign.revision,
      }),
    }).catch(() => {})
  }, [campaign.id, campaign.revision, previewOnly])

  const requiredTasks = campaign.tasks.filter(t => t.required)
  const requiredDone = requiredTasks.filter(t => completed.includes(t.id)).length
  const progressPct = requiredTasks.length ? Math.round((requiredDone / requiredTasks.length) * 100) : 100

  async function recordClick() {
    if (previewOnly) return
    void fetch('/api/campus/campaign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'click',
        campaignId: campaign.id,
        revision: campaign.revision,
      }),
    }).catch(() => {})
  }

  async function markTaskDone(taskId: string) {
    if (completed.includes(taskId) || busyTask) return
    if (previewOnly) {
      setCompleted(prev => [...prev, taskId])
      setStatusMsg('Preview mode: step marked complete.')
      return
    }
    setBusyTask(taskId)
    setStatusMsg('')
    try {
      const res = await fetch('/api/campus/campaign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'complete_task',
          campaignId: campaign.id,
          revision: campaign.revision,
          taskId,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not save task progress.')
      setCompleted(data.completedTaskIds || [])
      if (data.unlocked) {
        onClaim(data as UnifiedAccessState)
      }
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Could not save progress. Please try again.')
    } finally {
      setBusyTask(null)
    }
  }

  async function handleTaskAction(task: CampaignTask) {
    setStatusMsg('')
    if (task.kind === 'visit') {
      const target = task.url || campaign.externalUrl
      if (target) {
        window.open(target, '_blank', 'noopener,noreferrer')
        void recordClick()
      }
      await markTaskDone(task.id)
      return
    }

    if (task.kind === 'download') {
      const href = task.url || (campaign.imageUrl ? `${campaign.imageUrl}&download=1` : '')
      if (href) {
        const a = document.createElement('a')
        a.href = href
        a.download = 'MELNEST-Campus-Flyer'
        document.body.appendChild(a)
        a.click()
        a.remove()
      }
      await markTaskDone(task.id)
      return
    }

    if (task.kind === 'copy') {
      const text = task.copyText || task.instructions || campaign.description || campaign.title
      try {
        await navigator.clipboard.writeText(text)
        setStatusMsg('Promotional text copied to your clipboard.')
        setManualCopyId(null)
        await markTaskDone(task.id)
      } catch {
        setManualCopyId(task.id)
        setStatusMsg('Copy the text below manually, then confirm.')
      }
      return
    }

    if (task.kind === 'share') {
      const shareText = task.copyText || task.instructions || `${campaign.title}${campaign.externalUrl ? ` — ${campaign.externalUrl}` : ''}`
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({
            title: campaign.title,
            text: shareText,
            url: task.url || campaign.externalUrl || undefined,
          })
          await markTaskDone(task.id)
          return
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return
        }
      }
      const wa = `https://wa.me/?text=${encodeURIComponent(shareText)}`
      window.open(wa, '_blank', 'noopener,noreferrer')
      void recordClick()
      await markTaskDone(task.id)
      return
    }

    // 'view' or 'custom'
    await markTaskDone(task.id)
  }

  return (
    <dialog
      ref={dialog}
      className="reward-dialog campaign-dialog"
      aria-labelledby="campaign-modal-title"
      onCancel={e => {
        e.preventDefault()
        if (!busyTask) onClose()
      }}
    >
      <header className="campaign-modal-head">
        <div>
          <span className="dash-uni-badge">
            Unlock {formatDurationMinutes(campaign.durationMinutes)} of downloads
          </span>
          <h2 id="campaign-modal-title" className="modal-title" style={{ marginTop: '.35rem' }}>
            {campaign.title}
          </h2>
        </div>
        <button
          type="button"
          className="reward-close"
          onClick={onClose}
          disabled={Boolean(busyTask)}
          aria-label="Close"
        >
          ×
        </button>
      </header>

      {campaign.imageUrl && (
        <img
          src={campaign.imageUrl}
          alt={campaign.title}
          loading="lazy"
          className="campaign-flyer-img"
        />
      )}

      {campaign.description && <p className="campaign-desc">{campaign.description}</p>}
      {campaign.instructions && <p className="campaign-instructions">{campaign.instructions}</p>}

      {campaign.externalUrl && (
        <p style={{ marginBottom: '.75rem' }}>
          <a
            href={campaign.externalUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void recordClick()}
          >
            Visit sponsor website ↗
          </a>
        </p>
      )}

      {/* Progress Bar */}
      <div className="campaign-progress-wrap" aria-live="polite">
        <div className="campaign-progress-meta">
          <strong>
            {requiredDone} of {requiredTasks.length} required step{requiredTasks.length === 1 ? '' : 's'} completed
          </strong>
          <span>{progressPct}%</span>
        </div>
        <div className="onboarding-bar-track" aria-hidden="true">
          <div className="onboarding-bar-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {/* Ordered Task List */}
      <ol className="campaign-task-list">
        {campaign.tasks.map(task => {
          const isDone = completed.includes(task.id)
          const isWorking = busyTask === task.id
          return (
            <li key={task.id} className={`campaign-task-card${isDone ? ' done' : ''}`}>
              <div className="campaign-task-top">
                <strong>{task.label || TASK_KIND_LABELS[task.kind]}</strong>
                <span className={`dash-pill ${isDone ? 'pinned' : task.required ? 'upcoming' : 'past'}`}>
                  {isDone ? 'Completed' : task.required ? 'Required' : 'Optional'}
                </span>
              </div>
              {task.instructions && <p className="campaign-task-desc">{task.instructions}</p>}

              {manualCopyId === task.id && (
                <textarea
                  readOnly
                  rows={4}
                  value={task.copyText || task.instructions}
                  onCopy={() => void markTaskDone(task.id)}
                />
              )}

              {!isDone && (
                <button
                  type="button"
                  className="onboarding-btn-secondary"
                  disabled={Boolean(busyTask)}
                  onClick={() => void handleTaskAction(task)}
                >
                  {isWorking
                    ? 'Saving…'
                    : task.kind === 'visit'
                    ? 'Open Link →'
                    : task.kind === 'download'
                    ? 'Download Flyer'
                    : task.kind === 'copy'
                    ? 'Copy Text'
                    : task.kind === 'share'
                    ? 'Share Content'
                    : task.kind === 'view'
                    ? 'I have viewed this ad'
                    : 'Mark step complete'}
                </button>
              )}
            </li>
          )
        })}
      </ol>

      <p className="campaign-honesty-note">
        Steps are recorded in this browser; external platforms (such as WhatsApp) do not send independent publication confirmation.
      </p>

      {statusMsg && (
        <p role="status" aria-live="polite" style={{ fontWeight: 600 }}>
          {statusMsg}
        </p>
      )}
    </dialog>
  )
}

// ─── LEGACY EASEFLOW FALLBACK (PRESERVED UNTIL ADMIN CREATES CAMPAIGNS) ───────

async function recordLegacyProgress(action: 'copied' | 'returned'): Promise<UnifiedAccessState> {
  const response = await fetch('/api/ad/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
    keepalive: true,
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Could not save sharing progress.')
  return {
    mode: 'legacy',
    adsEnabled: true,
    unlocked: Boolean(data.expiresAt),
    expiresAt: data.expiresAt,
    checkedAt: data.checkedAt,
    step: data.step,
  }
}

function LegacyEaseFlowDialog({
  initialStep,
  onClose,
  onClaim,
}: {
  initialStep: 'copy' | 'leave' | 'confirm'
  onClose: () => void
  onClaim: (access: UnifiedAccessState) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [flyer, setFlyer] = useState<File | null>(null)
  const [message, setMessage] = useState('')
  const [copyMessage, setCopyMessage] = useState('')
  const [manualCopy, setManualCopy] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const [whatsApp, setWhatsApp] = useState('https://web.whatsapp.com/')
  const copyField = useRef<HTMLTextAreaElement>(null)
  const [step, setStep] = useState(initialStep)
  const tracking = useRef(initialStep === 'leave')
  const copyRequest = useRef<Promise<boolean> | null>(null)
  const away = useRef(false)

  useEffect(() => {
    try {
      away.current = tracking.current && sessionStorage.getItem(AWAY_KEY) === '1'
    } catch {}
    async function onVisibility() {
      if (!tracking.current) return
      if (document.visibilityState === 'hidden') {
        away.current = true
        try {
          sessionStorage.setItem(AWAY_KEY, '1')
        } catch {}
      } else if (document.visibilityState === 'visible' && away.current) {
        away.current = false
        if (copyRequest.current && !(await copyRequest.current)) return
        try {
          const access = await recordLegacyProgress('returned')
          setStep(access.step)
          tracking.current = access.step === 'leave'
          try {
            sessionStorage.removeItem(AWAY_KEY)
          } catch {}
          setMessage('')
        } catch {
          setMessage('Could not save your return. Switch away and come back to retry.')
        }
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    void onVisibility()
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) setWhatsApp('whatsapp://')
    const controller = new AbortController()
    async function prepareShare() {
      if (typeof navigator.canShare !== 'function' || typeof navigator.share !== 'function') return
      try {
        const response = await fetch(LEGACY_FLYER, { signal: controller.signal })
        if (!response.ok) return
        const file = new File([await response.blob()], 'EaseFlow-flyer.jpg', { type: 'image/jpeg' })
        if (!controller.signal.aborted && navigator.canShare({ files: [file] })) setFlyer(file)
      } catch {}
    }
    void prepareShare()
    return () => {
      controller.abort()
      modal.close()
      document.body.style.overflow = overflow
    }
  }, [])

  useEffect(() => {
    if (manualCopy) {
      copyField.current?.focus()
      copyField.current?.select()
    }
  }, [manualCopy])

  function didCopy() {
    setCopyMessage('Write-up copied. Paste it as the flyer caption on your Status.')
    if (tracking.current || step === 'confirm') return
    tracking.current = true
    away.current = false
    try {
      sessionStorage.removeItem(AWAY_KEY)
    } catch {}
    copyRequest.current = recordLegacyProgress('copied')
      .then(access => {
        setStep(access.step)
        setMessage('')
        return true
      })
      .catch(() => {
        tracking.current = false
        setMessage('Could not save your progress. Copy the write-up again to retry.')
        return false
      })
  }

  async function copyWriteUp() {
    try {
      await navigator.clipboard.writeText(LEGACY_WRITE_UP)
      setManualCopy(false)
      didCopy()
    } catch {
      setManualCopy(true)
      setCopyMessage('Select and copy the write-up below.')
    }
  }

  async function shareFlyer() {
    if (!flyer) return
    try {
      await navigator.share({ files: [flyer] })
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        setMessage('Image sharing is unavailable. Use Download Flyer to save the image.')
      }
    }
  }

  async function claim() {
    if (step !== 'confirm' || claiming) return
    setClaiming(true)
    setMessage('')
    try {
      const response = await fetch('/api/ad/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ posted: true }),
      })
      const data = await response.json()
      if (response.status === 409) {
        setStep(data.step)
        tracking.current = data.step === 'leave'
      }
      if (!response.ok) throw new Error(data.error || 'Could not claim your reward. Please try again.')
      onClaim({
        mode: 'legacy',
        adsEnabled: true,
        unlocked: Boolean(data.expiresAt),
        expiresAt: data.expiresAt,
        checkedAt: data.checkedAt,
        step: data.step,
      })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not claim your reward. Please try again.')
      setClaiming(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="reward-dialog"
      aria-labelledby="reward-title"
      onCancel={event => {
        event.preventDefault()
        if (!claiming) onClose()
      }}
    >
      <header>
        <h2 id="reward-title" className="modal-title">
          Share EaseFlow to unlock downloads
        </h2>
        <button type="button" className="reward-close" onClick={onClose} disabled={claiming} aria-label="Close">
          ×
        </button>
      </header>
      <p>Get 24 hours of unrestricted material downloads in this browser.</p>
      <img
        src={LEGACY_FLYER}
        alt="EaseFlow flyer promoting quotations, invoices, receipts and transaction tracking"
        width="2000"
        height="2000"
        loading="lazy"
      />
      <ol>
        <li>
          Save the flyer or share it directly from your device.
          <div className="reward-actions">
            <a className="btn-secondary" href={LEGACY_FLYER} download="EaseFlow-flyer.jpg">
              Download Flyer
            </a>
            {flyer && (
              <button type="button" className="btn-secondary" onClick={shareFlyer}>
                Share Flyer
              </button>
            )}
          </div>
        </li>
        <li>
          Copy the promotional write-up.
          <button type="button" className="btn-secondary" onClick={copyWriteUp}>
            Copy Write-up
          </button>
          <p role="status">{copyMessage}</p>
          {manualCopy && (
            <textarea
              ref={copyField}
              aria-label="Promotional write-up"
              readOnly
              value={LEGACY_WRITE_UP}
              rows={6}
              onCopy={({ currentTarget }) => {
                if (currentTarget.selectionStart === 0 && currentTarget.selectionEnd === LEGACY_WRITE_UP.length) didCopy()
                else setCopyMessage('Select the entire write-up and copy it.')
              }}
            />
          )}
        </li>
        <li>
          In WhatsApp, open Updates → My status. Add the flyer, paste the write-up as its caption and post.
          <a className="btn-secondary" href={whatsApp} target="_blank" rel="noopener noreferrer">
            Continue to WhatsApp
          </a>
        </li>
        <li>After copying, switch away from this tab or minimise the browser to post. Return here and confirm below.</li>
      </ol>
      <p role="status" aria-live="polite">
        {message}
      </p>
      <button type="button" className="btn-primary" onClick={claim} disabled={claiming || step !== 'confirm'}>
        {claiming ? 'Claiming…' : 'I have posted it'}
      </button>
    </dialog>
  )
}
