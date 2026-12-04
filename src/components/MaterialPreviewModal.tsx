import { useEffect, useState } from 'react'
import type { Course } from '../lib/supabase'

interface Props {
  course: Course
  isUnlocked: boolean
  isBookmarked: boolean
  audienceBadge?: string | null
  onClose: () => void
  onDownload: (course: Course) => void
  onToggleBookmark: (courseId: string) => void
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export default function MaterialPreviewModal({
  course,
  isUnlocked,
  isBookmarked,
  audienceBadge,
  onClose,
  onDownload,
  onToggleBookmark,
}: Props) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [previewError, setPreviewError] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function loadInlinePreview() {
    if (!isUnlocked || loadingPreview) return
    setLoadingPreview(true)
    setPreviewError('')
    try {
      const res = await fetch(
        `/api/download/request?fileId=${encodeURIComponent(course.id)}&preview=1`,
        { method: 'POST' }
      )
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not open PDF preview.')
      setPreviewUrl(data.url)
    } catch (e) {
      setPreviewError(e instanceof Error ? e.message : 'Preview unavailable right now.')
    } finally {
      setLoadingPreview(false)
    }
  }

  return (
    <div
      className="modal-overlay"
      style={{ display: 'flex', zIndex: 1000 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
      onClick={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="preview-modal-box">
        <div className="preview-modal-header">
          <div>
            <span className="preview-code-badge">
              {course.course_code} · {course.level}L · {course.semester === '1st' ? '1st Sem' : '2nd Sem'}
            </span>
            <h2 id="preview-modal-title" className="preview-modal-title">
              {course.title}
            </h2>
          </div>
          <button
            type="button"
            className="preview-close-btn"
            onClick={onClose}
            aria-label="Close material preview"
          >
            ×
          </button>
        </div>

        <div className="preview-meta-row">
          <span>Size: <strong>{course.file_size_label || 'PDF'}</strong></span>
          <span>Uploaded: <strong>{formatDate(course.created_at)}</strong></span>
          <span>Downloads: <strong>{course.download_count}</strong></span>
          {audienceBadge && <span>Target: <strong>{audienceBadge}</strong></span>}
        </div>

        {course.description && <p className="preview-desc">{course.description}</p>}

        {previewError && (
          <p role="alert" style={{ color: 'var(--danger)', fontSize: '.86rem', marginBottom: '.75rem' }}>
            {previewError}
          </p>
        )}

        {previewUrl ? (
          <div className="preview-frame-wrap">
            <iframe
              src={previewUrl}
              title={`PDF preview of ${course.title}`}
              className="preview-iframe"
            />
            <p className="preview-frame-note">
              Mobile browsers that don&apos;t render embedded PDFs can{' '}
              <a href={previewUrl} target="_blank" rel="noopener noreferrer">
                open the preview in a new tab
              </a>
              .
            </p>
          </div>
        ) : (
          <div className="preview-placeholder">
            {isUnlocked ? (
              <>
                <p>Ready to preview this PDF document without downloading a full copy first.</p>
                <button
                  type="button"
                  className="onboarding-btn-secondary"
                  disabled={loadingPreview}
                  onClick={() => void loadInlinePreview()}
                >
                  {loadingPreview ? 'Opening PDF preview…' : 'Open PDF preview'}
                </button>
              </>
            ) : (
              <p>
                Complete the quick access step by tapping <strong>Download PDF</strong> below to unlock both PDF previews and direct downloads.
              </p>
            )}
          </div>
        )}

        <div className="preview-actions">
          <button
            type="button"
            className="onboarding-btn-secondary"
            onClick={() => onToggleBookmark(course.id)}
          >
            {isBookmarked ? '★ Bookmarked' : '☆ Bookmark'}
          </button>
          <button
            type="button"
            className="onboarding-btn-primary"
            style={{ minHeight: '2.75rem', padding: '.55rem 1.2rem', fontSize: '.9rem' }}
            onClick={() => onDownload(course)}
          >
            Download PDF
          </button>
        </div>
      </div>
    </div>
  )
}
