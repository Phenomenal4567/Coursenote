import { createHmac, timingSafeEqual } from 'crypto'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function signPushReceipt(notice: string, subscription: string, secret: string) {
  return createHmac('sha256', secret).update(`campus-push-receipt:${notice}:${subscription}`).digest('base64url')
}

export function validPushReceipt(notice: unknown, subscription: unknown, signature: unknown, secret: string) {
  if (typeof notice !== 'string' || !uuid.test(notice) || typeof subscription !== 'string' || !uuid.test(subscription) ||
      typeof signature !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return false
  const expected = Buffer.from(signPushReceipt(notice, subscription, secret))
  const given = Buffer.from(signature)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
