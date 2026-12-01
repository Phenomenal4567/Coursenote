import { useEffect, useRef, useState } from 'react'
import type { DownloadAccess } from '../lib/download-access'

const FLYER = '/easeflow-flyer.jpg'
const AWAY_KEY = 'cn_share_away'
const WRITE_UP = `YOUR BUSINESS DESERVES EASEFLOW! 🚀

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
  initialStep: DownloadAccess['step']
  onClose: () => void
  onClaim: (access: DownloadAccess) => void
}

async function recordProgress(action: 'copied' | 'returned'): Promise<DownloadAccess> {
  const response = await fetch('/api/ad/progress', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }), keepalive: true,
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Could not save sharing progress.')
  return data
}

export default function AdGateModal({ initialStep, onClose, onClaim }: Props) {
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
    // A mobile browser may reload the tab while WhatsApp is open.
    try { away.current = tracking.current && sessionStorage.getItem(AWAY_KEY) === '1' } catch {}
    async function onVisibility() {
      if (!tracking.current) return
      if (document.visibilityState === 'hidden') {
        away.current = true
        try { sessionStorage.setItem(AWAY_KEY, '1') } catch {}
      } else if (document.visibilityState === 'visible' && away.current) {
        away.current = false
        if (copyRequest.current && !await copyRequest.current) return
        try {
          const access = await recordProgress('returned')
          setStep(access.step)
          tracking.current = access.step === 'leave'
          try { sessionStorage.removeItem(AWAY_KEY) } catch {}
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
        const response = await fetch(FLYER, { signal: controller.signal })
        if (!response.ok) return
        const file = new File([await response.blob()], 'EaseFlow-flyer.jpg', { type: 'image/jpeg' })
        if (!controller.signal.aborted && navigator.canShare({ files: [file] })) setFlyer(file)
      } catch { /* The download is available when file sharing is unavailable. */ }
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
    try { sessionStorage.removeItem(AWAY_KEY) } catch {}
    copyRequest.current = recordProgress('copied').then(access => {
      setStep(access.step)
      setMessage('')
      return true
    }).catch(() => {
      tracking.current = false
      setMessage('Could not save your progress. Copy the write-up again to retry.')
      return false
    })
  }

  async function copyWriteUp() {
    try {
      await navigator.clipboard.writeText(WRITE_UP)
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
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ posted: true }),
      })
      const data = await response.json()
      if (response.status === 409) {
        setStep(data.step)
        tracking.current = data.step === 'leave'
      }
      if (!response.ok) throw new Error(data.error || 'Could not claim your reward. Please try again.')
      onClaim(data)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not claim your reward. Please try again.')
      setClaiming(false)
    }
  }

  return (
    <dialog ref={dialog} className="reward-dialog" aria-labelledby="reward-title"
      onCancel={event => { event.preventDefault(); if (!claiming) onClose() }}>
      <header>
        <h2 id="reward-title" className="modal-title">Share EaseFlow to remove ads</h2>
        <button type="button" className="reward-close" onClick={onClose} disabled={claiming} aria-label="Close">×</button>
      </header>
      <p>Get 24 hours of ad-free CourseNotes downloads in this browser.</p>
      <img src={FLYER} alt="EaseFlow flyer promoting quotations, invoices, receipts and transaction tracking" width="2000" height="2000" />
      <ol>
        <li>Save the flyer or share it directly from your device.
          <div className="reward-actions">
            <a className="btn-secondary" href={FLYER} download="EaseFlow-flyer.jpg">Download Flyer</a>
            {flyer && <button className="btn-secondary" onClick={shareFlyer}>Share Flyer</button>}
          </div>
        </li>
        <li>Copy the promotional write-up.
          <button className="btn-secondary" onClick={copyWriteUp}>Copy Write-up</button>
          <p role="status">{copyMessage}</p>
          {manualCopy && <textarea ref={copyField} aria-label="Promotional write-up" readOnly value={WRITE_UP} rows={6}
            onCopy={({ currentTarget }) => {
              if (currentTarget.selectionStart === 0 && currentTarget.selectionEnd === WRITE_UP.length) didCopy()
              else setCopyMessage('Select the entire write-up and copy it.')
            }} />}
        </li>
        <li>In WhatsApp, open Updates → My status. Add the flyer, paste the write-up as its caption and post.
          <a className="btn-secondary" href={whatsApp} target="_blank" rel="noopener noreferrer">Continue to WhatsApp</a>
        </li>
        <li>After copying, switch away from this tab or minimise the browser to post. Return here and confirm below.</li>
      </ol>
      <p role="status" aria-live="polite">{message}</p>
      <button type="button" className="btn-primary" onClick={claim} disabled={claiming || step !== 'confirm'}>
        {claiming ? 'Claiming…' : 'I have posted it'}
      </button>
    </dialog>
  )
}
