import type { Course } from './supabase'

const BOOKMARKS_KEY = 'melnest.bookmarks.v1'
const HISTORY_KEY = 'melnest.download-history.v1'

export interface DownloadHistoryEntry {
  id: string
  title: string
  course_code: string
  level: string
  semester: string
  downloadedAt: string
}

export function getLocalBookmarks(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const parsed = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function setLocalBookmarks(ids: string[]): string[] {
  const unique = Array.from(new Set(ids)).slice(0, 500)
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(unique))
  } catch {}
  return unique
}

export function toggleLocalBookmark(courseId: string): { ids: string[]; saved: boolean } {
  const current = getLocalBookmarks()
  const exists = current.includes(courseId)
  const next = exists ? current.filter(id => id !== courseId) : [courseId, ...current]
  return { ids: setLocalBookmarks(next), saved: !exists }
}

export async function syncBookmark(courseId: string, saved: boolean): Promise<void> {
  try {
    await fetch('/api/campus/bookmarks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: courseId, saved }),
    })
  } catch {
    /* Local bookmark stays saved even offline or before DB migration. */
  }
}

export async function fetchServerBookmarks(): Promise<string[] | null> {
  try {
    const res = await fetch('/api/campus/bookmarks', { cache: 'no-store' })
    if (!res.ok) return null
    const data = await res.json()
    return Array.isArray(data.saved) ? data.saved : null
  } catch {
    return null
  }
}

export function getLocalDownloadHistory(): DownloadHistoryEntry[] {
  if (typeof window === 'undefined') return []
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (x): x is DownloadHistoryEntry =>
        Boolean(x && typeof x.id === 'string' && typeof x.downloadedAt === 'string')
    )
  } catch {
    return []
  }
}

export function recordLocalDownload(
  course: Pick<Course, 'id' | 'title' | 'course_code' | 'level' | 'semester'>
): DownloadHistoryEntry[] {
  const current = getLocalDownloadHistory()
  const entry: DownloadHistoryEntry = {
    id: course.id,
    title: course.title,
    course_code: course.course_code,
    level: course.level,
    semester: course.semester,
    downloadedAt: new Date().toISOString(),
  }
  const next = [entry, ...current.filter(item => item.id !== course.id)].slice(0, 100)
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch {}
  return next
}

export function clearLocalDownloadHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY)
  } catch {}
}
