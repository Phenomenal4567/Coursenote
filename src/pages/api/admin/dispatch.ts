import type { NextApiRequest, NextApiResponse } from 'next'
import { timingSafeEqual } from 'crypto'
import { verifyAdminToken } from '../../../lib/auth'
import { dispatchPush } from '../../../lib/push-notifications'

export default async function handler(req:NextApiRequest,res:NextApiResponse) {
  res.setHeader('Cache-Control','private, no-store')
  const expected = process.env.CRON_SECRET ? Buffer.from('Bearer '+process.env.CRON_SECRET) : null
  const given = Buffer.from(req.headers.authorization || '')
  const scheduler = expected && expected.length===given.length && timingSafeEqual(expected,given)
  const admin = req.method==='POST' && verifyAdminToken(req.cookies.admin_token || '') && req.headers['content-type']?.startsWith('application/json')
  if (!scheduler && !admin) return res.status(401).end()
  if (!['GET','POST'].includes(req.method || '')) return res.status(405).end()
  try {
    const result = await dispatchPush()
    return res.status(result.configured ? 200 : 503).json(result)
  }
  catch { return res.status(503).json({error:'The queue is temporarily unavailable.'}) }
}
