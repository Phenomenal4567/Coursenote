import type { NextApiRequest, NextApiResponse } from 'next'
import { supabase, AgendaItem } from '../../../lib/supabase'

export interface AgendaApiResponse {
  updates: AgendaItem[]
  total: number
  page: number
  totalPages: number
  limit: number
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<AgendaApiResponse | { error: string }>
) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET'])
    return res.status(405).json({ error: 'Method Not Allowed' })
  }

  try {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1)
    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit || '10'), 10) || 10))
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : ''

    const from = (page - 1) * limit
    const to = from + limit - 1

    let query = supabase
      .from('agenda_items')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })

    if (search) {
      // Search in title or message (case-insensitive)
      query = query.or(`title.ilike.%${search}%,message.ilike.%${search}%`)
    }

    query = query.range(from, to)

    const { data, count, error } = await query

    if (error) {
      return res.status(500).json({ error: error.message })
    }

    const total = count || 0
    const totalPages = Math.ceil(total / limit) || 1

    return res.status(200).json({
      updates: data || [],
      total,
      page,
      totalPages,
      limit,
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch agenda updates'
    return res.status(500).json({ error: message })
  }
}
