import type { NextApiRequest, NextApiResponse } from 'next'
import { supabaseAdmin } from '../../../lib/supabase'
import { verifyDownloadToken, hashToken } from '../../../lib/auth'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const { token, preview } = req.query
  const isPreview = preview === '1'
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ error: 'Missing token' })
  }

  const payload = verifyDownloadToken(token)
  if (!payload) {
    return res.status(401).json({ error: 'Invalid or expired token' })
  }

  const sb = supabaseAdmin()
  const tokenHash = hashToken(token)
  const now = new Date()

  // 1. Validate single-use token record
  const { data: tokenRecord, error: tokenError } = await sb
    .from('download_tokens')
    .select('*')
    .eq('token_hash', tokenHash)
    .single()

  if (tokenError || !tokenRecord) {
    return res.status(401).json({ error: 'Token not found' })
  }
  if (tokenRecord.redeemed) {
    return res.status(401).json({ error: 'Token already used' })
  }
  if (new Date(tokenRecord.expires_at) < now) {
    return res.status(401).json({ error: 'Token expired' })
  }

  // 2. Fetch course record
  const { data: course, error: courseError } = await sb
    .from('courses')
    .select('id, title, file_path')
    .eq('id', payload.fileId)
    .single()

  if (courseError || !course) {
    return res.status(404).json({ error: 'Course not found' })
  }

  // 3. Atomically mark token redeemed (prevent double-use)
  const { data: redeemed, error: redeemError } = await sb
    .from('download_tokens')
    .update({ redeemed: true, redeemed_at: now.toISOString() })
    .eq('token_hash', tokenHash)
    .eq('redeemed', false)
    .select('id')
    .maybeSingle()

  if (redeemError) {
    return res.status(500).json({ error: 'Failed to redeem token' })
  }
  if (!redeemed) return res.status(401).json({ error: 'Token already used' })

  // 4. Create 60-second signed Storage URL (direct CDN download avoids Vercel 4.5 MB body cap & mobile RAM spikes)
  const safeTitle = course.title.replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'course-notes'
  const filename = `${safeTitle}.pdf`

  const { data: urlData, error: urlError } = await sb.storage
    .from('course-pdfs')
    .createSignedUrl(course.file_path, 60, isPreview ? undefined : { download: filename })

  if (urlError || !urlData?.signedUrl) {
    return res.status(500).json({ error: 'Failed to generate download URL' })
  }

  // 5. Record verified download stats (for downloads, not inline previews)
  if (!isPreview) {
    const { error: creditError } = await sb
      .from('verified_downloads')
      .insert({ session_id: payload.sessionId, file_id: course.id })
    if (creditError) {
      return res.status(503).json({ error: 'Could not record your download. Please try again.' })
    }
    await sb.rpc('increment_download_count', { course_id: course.id })
  }

  // 6. Redirect directly to the short-lived signed Supabase Storage URL
  res.setHeader('Location', urlData.signedUrl)
  return res.status(302).end()
}
