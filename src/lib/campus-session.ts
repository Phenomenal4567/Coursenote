import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto'
import type { ServerResponse } from 'http'
import { serialize } from 'cookie'
import { readProfile, type AcademicProfile } from './academics'

const DEVICE_COOKIE = 'campus_device'
const PREF_COOKIE = 'campus_pref'
const ONE_YEAR = 365 * 24 * 60 * 60

function appendSetCookie(res: ServerResponse, cookieHeader: string) {
  const previous = res.getHeader('Set-Cookie')
  const list = Array.isArray(previous) ? previous.map(String) : previous ? [String(previous)] : []
  res.setHeader('Set-Cookie', [...list, cookieHeader])
}

function hmacSecret(): string {
  return process.env.JWT_SECRET || 'melnest-campus-dev-fallback-secret'
}

export function signProfileToken(profile: AcademicProfile): string {
  const payload = Buffer.from(JSON.stringify(profile), 'utf8').toString('base64url')
  const sig = createHmac('sha256', hmacSecret()).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

export function verifyProfileToken(token: string | undefined | null): AcademicProfile | null {
  if (!token || typeof token !== 'string') return null
  const dot = token.indexOf('.')
  if (dot <= 0 || dot >= token.length - 1) return null
  const payload = token.slice(0, dot)
  const givenSig = token.slice(dot + 1)
  const expectedSig = createHmac('sha256', hmacSecret()).update(payload).digest('base64url')
  const a = Buffer.from(givenSig)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    return readProfile(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')))
  } catch {
    return null
  }
}

export function setProfileCookie(res: ServerResponse, profile: AcademicProfile) {
  appendSetCookie(
    res,
    serialize(PREF_COOKIE, signProfileToken(profile), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: ONE_YEAR,
    })
  )
}

export function readProfileCookie(req: { cookies: Partial<Record<string, string>> }): AcademicProfile | null {
  return verifyProfileToken(req.cookies?.[PREF_COOKIE])
}

/**
 * Issues or reads the anonymous `campus_device` UUID v4 cookie (no fingerprinting)
 * and returns its 64-character SHA-256 hex digest for server-side persistence.
 */
export function campusDevice(req: { cookies: Partial<Record<string, string>> }, res: ServerResponse): string {
  let token = req.cookies[DEVICE_COOKIE]
  if (!token || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
    token = randomUUID()
    appendSetCookie(
      res,
      serialize(DEVICE_COOKIE, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: ONE_YEAR,
      })
    )
    req.cookies[DEVICE_COOKIE] = token
  }
  res.setHeader('Cache-Control', 'private, no-store')
  return createHash('sha256').update(token).digest('hex')
}
