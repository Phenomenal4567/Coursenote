import type { Course } from '../lib/supabase'

interface Props {
  course: Course
  isUnlocked: boolean
  isBookmarked?: boolean
  audienceBadge?: string | null
  downloadedAt?: string | null
  onDownload: (id: string) => void
  onPreview?: (course: Course) => void
  onToggleBookmark?: (id: string) => void
  style?: React.CSSProperties
}

function isNew(dateStr: string): boolean {
  const created = new Date(dateStr)
  const diff = (Date.now() - created.getTime()) / (1000 * 60 * 60 * 24)
  return diff <= 7
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '—'
  const mb = bytes / (1024 * 1024)
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`
}

export default function PDFCard({
  course,
  isUnlocked,
  isBookmarked = false,
  audienceBadge,
  downloadedAt,
  onDownload,
  onPreview,
  onToggleBookmark,
  style,
}: Props) {
  const newBadge = isNew(course.created_at)
  const semLabel = course.semester === '1st' ? '1st Sem' : '2nd Sem'

  return (
    <article className="pdf-card" style={style}>
      <div className="card-header">
        <div className="card-code-group">
          <span className="card-code">{course.course_code}</span>
          <div className="card-badges">
            <span className="badge badge-level">{course.level}L</span>
            <span className="badge badge-sem">{semLabel}</span>
            {newBadge && <span className="badge badge-new">New</span>}
          </div>
        </div>
        {onToggleBookmark && (
          <button
            type="button"
            className={`card-bookmark-btn${isBookmarked ? ' active' : ''}`}
            onClick={() => onToggleBookmark(course.id)}
            aria-label={isBookmarked ? `Remove ${course.title} from bookmarks` : `Bookmark ${course.title}`}
            aria-pressed={isBookmarked}
            title={isBookmarked ? 'Bookmarked' : 'Bookmark material'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill={isBookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
          </button>
        )}
      </div>

      <h3 className="card-title">{course.title}</h3>
      {audienceBadge && (
        <div className="card-audience-tag">{audienceBadge}</div>
      )}

      <div className="card-meta">
        <span>{course.file_size_label || formatBytes(course.file_size)}</span>
        <span>·</span>
        <span>{formatDate(course.created_at)}</span>
        {downloadedAt && (
          <>
            <span>·</span>
            <span>Downloaded {formatDate(downloadedAt)}</span>
          </>
        )}
      </div>

      {course.description && <p className="card-desc">{course.description}</p>}

      <div className="card-actions-row">
        {onPreview && (
          <button
            type="button"
            className="btn-card-preview"
            onClick={() => onPreview(course)}
          >
            Preview
          </button>
        )}
        <button
          type="button"
          className={`btn-download${isUnlocked ? ' unlocked' : ''}`}
          onClick={() => onDownload(course.id)}
        >
          <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
          Download PDF
        </button>
      </div>
    </article>
  )
}

export function SkeletonCard({ style }: { style?: React.CSSProperties }) {
  return (
    <div className="skeleton" style={style}>
      <div className="card-header" style={{ marginBottom: '1rem' }}>
        <div className="skel" style={{ width: 64, height: 18, borderRadius: 6 }} />
        <div style={{ display: 'flex', gap: '.4rem' }}>
          <div className="skel" style={{ width: 36, height: 22, borderRadius: 20 }} />
          <div className="skel" style={{ width: 50, height: 22, borderRadius: 20 }} />
        </div>
      </div>
      <div className="skel" style={{ width: '80%', height: 18, marginBottom: '.8rem' }} />
      <div style={{ display: 'flex', gap: '1rem', marginBottom: '.8rem' }}>
        <div className="skel" style={{ width: '35%', height: 12 }} />
        <div className="skel" style={{ width: '35%', height: 12 }} />
      </div>
      <div className="skel" style={{ width: '100%', height: 36, borderRadius: 8 }} />
    </div>
  )
}
