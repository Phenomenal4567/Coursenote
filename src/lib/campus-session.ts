import { createHash, randomUUID } from 'crypto'
import type { ServerResponse } from 'http'
import { serialize } from 'cookie'

export function campusDevice(req: { cookies: Partial<Record<string, string>> }, res: ServerResponse) {
  let token = req.cookies.campus_device
  if (!token || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
    token = randomUUID()
    const previous = res.getHeader('Set-Cookie')
    res.setHeader('Set-Cookie', [...(Array.isArray(previous) ? previous : previous ? [String(previous)] : []),
      serialize('campus_device', token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 31536000 })])
    req.cookies.campus_device = token
  }
  res.setHeader('Cache-Control', 'private, no-store')
  return createHash('sha256').update(token).digest('hex')
}
