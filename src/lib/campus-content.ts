export const categories = [
  'Lecture notes',
  'Handout',
  'Past questions',
  'Textbook',
  'Practical manual',
  'Assignment',
  'Study guide',
  'Revision',
  'Other',
]

export const requestCategories = [
  'Lecture notes',
  'Past questions',
  'Other material',
  'Academic question',
  'Incorrect resource',
  'Broken link',
  'Technical problem',
  'Suggestion',
  'General enquiry',
  'Other',
]

export const requestStates = [
  'pending',
  'in progress',
  'awaiting student',
  'resolved',
  'closed',
  'archived',
] as const

export type RequestState = (typeof requestStates)[number]

export const taskKinds = ['view', 'visit', 'download', 'copy', 'share', 'confirm']

export const VOICE_REACTIONS = ['👍', '❤️', '🙏', '🔥', '💡'] as const
export type VoiceReaction = (typeof VOICE_REACTIONS)[number]

export interface VoiceSchedule {
  enabled?: boolean
  /** 0 = Sunday .. 5 = Friday .. 6 = Saturday (Africa/Lagos WAT) */
  days?: number[]
  /** HH:MM in 24h Africa/Lagos WAT */
  startTime?: string
  /** HH:MM in 24h Africa/Lagos WAT */
  endTime?: string
}

export function activeWindow(start?: string | null, end?: string | null, now = Date.now()) {
  return (!start || Date.parse(start) <= now) && (!end || Date.parse(end) > now)
}

/**
 * Evaluates both one-off opening/closing timestamps and optional recurring
 * weekly Africa/Lagos (WAT, UTC+1) schedule windows (e.g. Friday evenings).
 */
export function isVoiceScheduleOpen(
  schedule?: VoiceSchedule | null,
  opens?: string | null,
  closes?: string | null,
  now = Date.now()
): boolean {
  if (!activeWindow(opens, closes, now)) return false
  if (!schedule || !schedule.enabled) return true
  const days = Array.isArray(schedule.days) ? schedule.days : []
  if (days.length === 0) return true

  // Africa/Lagos is UTC+1 year-round (no DST)
  const lagos = new Date(now + 60 * 60 * 1000)
  const day = lagos.getUTCDay()
  if (!days.includes(day)) return false

  const mins = lagos.getUTCHours() * 60 + lagos.getUTCMinutes()
  const parseHHMM = (val?: string) => {
    if (!val || !/^\d{2}:\d{2}$/.test(val)) return null
    const [h, m] = val.split(':').map(Number)
    if (h < 0 || h > 23 || m < 0 || m > 59) return null
    return h * 60 + m
  }
  const startM = parseHHMM(schedule.startTime)
  const endM = parseHHMM(schedule.endTime)
  if (startM === null || endM === null) return true
  if (startM <= endM) return mins >= startM && mins <= endM
  // Overnight window (e.g. 20:00 -> 02:00)
  return mins >= startM || mins <= endM
}

const PII_REGEX =
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?234|0)[\s()-]*[789](?:[\s()-]*\d){9}\b|\+\d{1,3}[\s()-]*\d{3}[\s()-]*\d{3,4}[\s()-]*\d{3,4}\b/i

const UNSAFE_LINK_REGEX =
  /(?:javascript:|data:|vbscript:|http:\/\/|https?:\/\/(?:\d{1,3}\.){3}\d{1,3}|bit\.ly\/|tinyurl\.com\/|t\.co\/)/i

function fastStableHash(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
}

export function sanitizeAndValidateContent(
  raw: unknown,
  maxLen: number
): { ok: true; text: string; hash: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Enter a message.' }
  // Strip control characters except newlines and tabs
  const text = raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim()
  if (!text) return { ok: false, error: 'Message cannot be empty.' }
  if (text.length > maxLen) {
    return { ok: false, error: `Message exceeds the maximum length of ${maxLen} characters.` }
  }
  if (PII_REGEX.test(text)) {
    return {
      ok: false,
      error: 'Please remove personal contact information (email addresses or phone numbers) before posting.',
    }
  }
  if (UNSAFE_LINK_REGEX.test(text)) {
    return {
      ok: false,
      error: 'Unsafe, shortened, or non-HTTPS links are not permitted in Student Voice.',
    }
  }
  const hash = fastStableHash(text.toLowerCase().replace(/\s+/g, ' '))
  return { ok: true, text, hash }
}

/**
 * Generates a stable, non-identifying anonymous label scoped to a single thread.
 * Raw device hashes are never sent to clients.
 */
export function anonymousAuthorLabel(threadId: string, deviceHash: string, opDeviceHash?: string | null): string {
  if (opDeviceHash && deviceHash === opDeviceHash) return 'Original Poster'
  const hex = fastStableHash(`${threadId}:${deviceHash}`)
  const code = (parseInt(hex.slice(0, 6), 16) % 900) + 100
  return `Anonymous #${code}`
}
