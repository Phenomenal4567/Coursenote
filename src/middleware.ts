import { NextRequest, NextResponse } from 'next/server'

// Give the first document a device cookie before its parallel API requests start.
export function middleware(req: NextRequest) {
  const response = NextResponse.next()
  if (!req.cookies.has('campus_device')) {
    const value = crypto.randomUUID()
    req.cookies.set('campus_device', value)
    const first = NextResponse.next({ request: { headers: req.headers } })
    first.cookies.set('campus_device', value, { path: '/', sameSite: 'lax', httpOnly: true, secure: req.nextUrl.protocol === 'https:', maxAge: 31536000 })
    first.headers.set('Cache-Control', 'private, no-store')
    return first
  }
  return response
}
export const config = { matcher: ['/', '/materials', '/agenda', '/exam', '/help', '/voice', '/more', '/notifications', '/preferences', '/install', '/about'] }
