import { campusRoute, expectValue } from '../../../lib/campus-api'
import { supabaseAdmin } from '../../../lib/supabase'
import { logAdminAudit } from '../../../lib/push-notifications'

interface StorageFileInfo {
  path: string
  category: 'courses' | 'agenda' | 'campaigns' | 'help'
  size: number
  createdAt: string | null
  referenced: boolean
}

async function listPrefix(prefix: string): Promise<Array<{ path: string; size: number; createdAt: string | null }>> {
  const sb = supabaseAdmin()
  const out: Array<{ path: string; size: number; createdAt: string | null }> = []
  const { data, error } = await sb.storage.from('course-pdfs').list(prefix, { limit: 1000 })
  if (error || !data) return out

  for (const item of data) {
    if (!item.name || item.name === '.emptyFolderPlaceholder') continue
    const fullPath = prefix ? `${prefix}/${item.name}` : item.name
    const isFolder = item.id === null
    if (isFolder) {
      if (prefix === 'help') {
        const sub = await listPrefix(fullPath)
        out.push(...sub)
      }
      continue
    }
    const size = Number((item.metadata as Record<string, unknown> | null)?.size || 0)
    out.push({ path: fullPath, size, createdAt: item.created_at || null })
  }
  return out
}

async function loadReferencedPaths(): Promise<Set<string>> {
  const sb = supabaseAdmin()
  const refs = new Set<string>()

  const [courses, agendas, campaigns, helpFiles] = await Promise.all([
    sb.from('courses').select('file_path').limit(2000),
    sb.from('agenda_items').select('attachments').limit(2000),
    sb.from('campus_campaigns').select('image_path').limit(500),
    sb.from('campus_attachments').select('path').limit(5000),
  ])

  for (const r of (courses.data || []) as Array<{ file_path?: string }>) {
    if (r.file_path) refs.add(r.file_path)
  }
  for (const r of (agendas.data || []) as Array<{ attachments?: Array<{ path?: string }> }>) {
    if (Array.isArray(r.attachments)) {
      for (const a of r.attachments) if (a?.path) refs.add(a.path)
    }
  }
  for (const r of (campaigns.data || []) as Array<{ image_path?: string }>) {
    if (r.image_path) refs.add(r.image_path)
  }
  for (const r of (helpFiles.data || []) as Array<{ path?: string }>) {
    if (r.path) refs.add(r.path)
  }

  return refs
}

export default campusRoute(
  ['GET', 'DELETE'],
  async (req, res) => {
    if (req.method === 'DELETE') {
      const targetPath = typeof req.query.path === 'string' ? req.query.path.trim() : ''
      expectValue(targetPath && !targetPath.includes('..'), 'Invalid storage path.')
      const refs = await loadReferencedPaths()
      expectValue(
        !refs.has(targetPath),
        'This file is still referenced by a live database record and cannot be deleted here.',
        409
      )
      const { error } = await supabaseAdmin().storage.from('course-pdfs').remove([targetPath])
      expectValue(!error, 'Could not remove file from storage.', 500)
      void logAdminAudit('storage.delete_orphan', targetPath)
      return res.json({ ok: true })
    }

    const [rootFiles, agendaFiles, campaignFiles, helpFiles, refs] = await Promise.all([
      listPrefix(''),
      listPrefix('agenda'),
      listPrefix('campaigns'),
      listPrefix('help'),
      loadReferencedPaths(),
    ])

    const all: StorageFileInfo[] = [
      ...rootFiles.map(f => ({ ...f, category: 'courses' as const, referenced: refs.has(f.path) })),
      ...agendaFiles.map(f => ({ ...f, category: 'agenda' as const, referenced: refs.has(f.path) })),
      ...campaignFiles.map(f => ({ ...f, category: 'campaigns' as const, referenced: refs.has(f.path) })),
      ...helpFiles.map(f => ({ ...f, category: 'help' as const, referenced: refs.has(f.path) })),
    ]

    const totals = {
      totalBytes: 0,
      totalFiles: all.length,
      coursesBytes: 0,
      coursesCount: 0,
      agendaBytes: 0,
      agendaCount: 0,
      campaignsBytes: 0,
      campaignsCount: 0,
      helpBytes: 0,
      helpCount: 0,
      orphanCount: 0,
      orphanBytes: 0,
    }

    for (const f of all) {
      totals.totalBytes += f.size
      if (f.category === 'courses') {
        totals.coursesBytes += f.size
        totals.coursesCount++
      } else if (f.category === 'agenda') {
        totals.agendaBytes += f.size
        totals.agendaCount++
      } else if (f.category === 'campaigns') {
        totals.campaignsBytes += f.size
        totals.campaignsCount++
      } else {
        totals.helpBytes += f.size
        totals.helpCount++
      }
      if (!f.referenced) {
        totals.orphanCount++
        totals.orphanBytes += f.size
      }
    }

    const largeFiles = [...all].sort((a, b) => b.size - a.size).slice(0, 15)
    const orphans = all.filter(f => !f.referenced).slice(0, 100)

    return res.json({ totals, largeFiles, orphans })
  },
  true
)
