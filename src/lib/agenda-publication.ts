import { audience, database, expectValue, field } from './campus-api'
import { AGENDA_CATEGORIES } from './notice-types'
import { supabaseAdmin } from './supabase'
import type { AgendaItem } from './supabase'

export function groups(value: unknown) {
  expectValue(Array.isArray(value) && value.length <= 12, 'Choose up to twelve academic groups.')
  return value.map(item => {
    expectValue(item && typeof item === 'object', 'Choose a valid audience.')
    const group = audience(item)
    expectValue(Object.keys(group).length, 'A group needs at least one academic filter.')
    return group
  })
}

export function dateValue(value: unknown) {
  if (!value) return null
  expectValue(
    typeof value === 'string' && Number.isFinite(Date.parse(value)),
    'Enter a valid publication, event or expiry time.'
  )
  return new Date(value).toISOString()
}

export function agendaCategory(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'General information'
  expectValue(
    typeof value === 'string' && (AGENDA_CATEGORIES as readonly string[]).includes(value),
    'Choose a valid agenda category.'
  )
  return value
}

export const fileMimes: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
}

export function agendaAttachments(value: unknown) {
  expectValue(Array.isArray(value) && value.length <= 8, 'Choose at most eight attachments or links.')
  return value.map(item => {
    const name = field(item?.name, 160, 'attachment name')
    if (item?.url) {
      let url: URL
      try {
        url = new URL(item.url)
      } catch {
        throw new Error('Invalid link')
      }
      expectValue(
        url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 2048,
        'Enter an HTTPS link.'
      )
      return { name, url: url.href }
    }
    expectValue(
      typeof item?.path === 'string' &&
        /^agenda\/[0-9a-f-]{36}\.(pdf|png|jpe?g|webp|docx?|xlsx?)$/i.test(item.path),
      'Choose a valid uploaded file.'
    )
    return { name, path: item.path }
  })
}

export async function agendaForDevice(
  device: string,
  page: number,
  limit: number,
  search: string,
  item?: string
) {
  expectValue(!item || /^[0-9a-f-]{36}$/i.test(item), 'Invalid agenda item.')
  const sb = supabaseAdmin()
  const result = await sb
    .rpc(
      'campus_agenda_for_device',
      { p_device: device, p_search: search.slice(0, 150), p_item: item || null },
      { count: 'exact' }
    )
    .range((page - 1) * limit, page * limit - 1)

  if (result.error && ['PGRST202', '42883'].includes((result.error as { code?: string }).code || '')) {
    let q = sb.from('agenda_items').select('*', { count: 'exact' }).order('created_at', { ascending: false })
    if (item) q = q.eq('id', item)
    if (search.trim()) {
      const clean = search.replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 100)
      if (clean) q = q.or(`title.ilike.%${clean}%,message.ilike.%${clean}%`)
    }
    const fallback = await q.range((page - 1) * limit, page * limit - 1)
    return {
      updates: (database(fallback) || []) as AgendaItem[],
      total: fallback.count || 0,
      page,
      limit,
      totalPages: Math.ceil((fallback.count || 0) / limit),
    }
  }
  return {
    updates: (database(result) || []) as AgendaItem[],
    total: result.count || 0,
    page,
    limit,
    totalPages: Math.ceil((result.count || 0) / limit),
  }
}
