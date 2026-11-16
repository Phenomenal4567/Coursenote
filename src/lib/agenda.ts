/**
 * Utilities for formatting and handling School Agenda dates in Africa/Lagos time (WAT, UTC+1).
 */

const LAGOS_TIMEZONE = 'Africa/Lagos'

/**
 * Format an ISO timestamp in Africa/Lagos time (e.g., "Wed, 18 Nov 2026, 2:00 PM (WAT)").
 */
export function formatLagosDateTime(
  isoString: string | null | undefined,
  includeWeekday = true
): string {
  if (!isoString) return ''
  const date = new Date(isoString)
  if (isNaN(date.getTime())) return ''

  const options: Intl.DateTimeFormatOptions = {
    timeZone: LAGOS_TIMEZONE,
    ...(includeWeekday ? { weekday: 'short' } : {}),
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }

  const formatted = new Intl.DateTimeFormat('en-GB', options).format(date)
  return `${formatted} WAT`
}

/**
 * Format only the date portion in Africa/Lagos time (e.g., "18 Nov 2026").
 */
export function formatLagosDateOnly(isoString: string | null | undefined): string {
  if (!isoString) return ''
  const date = new Date(isoString)
  if (isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: LAGOS_TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

/**
 * Convert an ISO date string into 'YYYY-MM-DDTHH:mm' in Africa/Lagos timezone (UTC+1),
 * suitable for binding to an HTML `<input type="datetime-local">`.
 */
export function toLagosInputDateTime(isoString: string | null | undefined): string {
  if (!isoString) return ''
  const d = new Date(isoString)
  if (isNaN(d.getTime())) return ''

  // Africa/Lagos is strictly UTC+1 (3600 seconds)
  const lagosOffsetMs = 60 * 60 * 1000
  const lagosDate = new Date(d.getTime() + lagosOffsetMs)
  const yyyy = lagosDate.getUTCFullYear()
  const mm = String(lagosDate.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(lagosDate.getUTCDate()).padStart(2, '0')
  const hh = String(lagosDate.getUTCHours()).padStart(2, '0')
  const min = String(lagosDate.getUTCMinutes()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`
}

/**
 * Convert an `<input type="datetime-local">` value (assumed to be entered by admin in Lagos time)
 * into a UTC ISO 8601 string for storing in PostgreSQL TIMESTAMPTZ.
 */
export function lagosInputToISO(inputValue: string | null | undefined): string | null {
  if (!inputValue || !inputValue.trim()) return null
  const trimmed = inputValue.trim()
  // Ensure format is YYYY-MM-DDTHH:mm
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    throw new Error('Invalid date/time format. Expected YYYY-MM-DDTHH:mm')
  }
  const isoStr = `${trimmed.slice(0, 16)}:00+01:00`
  const d = new Date(isoStr)
  if (isNaN(d.getTime())) {
    throw new Error('Invalid date/time value')
  }
  return d.toISOString()
}

export type EventStatus = 'upcoming' | 'past' | 'announcement'

/**
 * Determine whether an event/deadline is upcoming or has passed (or is an announcement).
 */
export function getEventStatus(eventDateIso: string | null | undefined): EventStatus {
  if (!eventDateIso) return 'announcement'
  const eventTime = new Date(eventDateIso).getTime()
  if (isNaN(eventTime)) return 'announcement'
  return eventTime >= Date.now() ? 'upcoming' : 'past'
}
