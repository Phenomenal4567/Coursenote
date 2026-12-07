export const PUSH_ALERT_SCHEDULE_KEY = 'melnest.push-alert-setup.v1'
export const LEGACY_PUSH_DISMISS_KEY = 'melnest.push-prompt-dismissed-until'
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

export type PushPromptKind = 'initial-setup' | 'seven-day-reminder'

export interface PushAlertScheduleState {
  firstSeenAt: number
  lastDismissedAt: number | null
  remindAt: number | null
  dismissCount: number
  activatedAt: number | null
}

function defaultState(now = Date.now()): PushAlertScheduleState {
  return {
    firstSeenAt: now,
    lastDismissedAt: null,
    remindAt: null,
    dismissCount: 0,
    activatedAt: null,
  }
}

export function readPushAlertSchedule(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : null,
  now = Date.now()
): PushAlertScheduleState {
  if (!storage) return defaultState(now)
  try {
    const raw = storage.getItem(PUSH_ALERT_SCHEDULE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PushAlertScheduleState>
      if (parsed && typeof parsed === 'object') {
        return {
          firstSeenAt:
            typeof parsed.firstSeenAt === 'number' && Number.isFinite(parsed.firstSeenAt)
              ? parsed.firstSeenAt
              : now,
          lastDismissedAt:
            typeof parsed.lastDismissedAt === 'number' && Number.isFinite(parsed.lastDismissedAt)
              ? parsed.lastDismissedAt
              : null,
          remindAt:
            typeof parsed.remindAt === 'number' && Number.isFinite(parsed.remindAt)
              ? parsed.remindAt
              : null,
          dismissCount:
            typeof parsed.dismissCount === 'number' && parsed.dismissCount >= 0
              ? Math.floor(parsed.dismissCount)
              : 0,
          activatedAt:
            typeof parsed.activatedAt === 'number' && Number.isFinite(parsed.activatedAt)
              ? parsed.activatedAt
              : null,
        }
      }
    }

    // Migrate legacy 7-day dismiss timestamp if present
    const legacyUntil = Number(storage.getItem(LEGACY_PUSH_DISMISS_KEY) || 0)
    if (Number.isFinite(legacyUntil) && legacyUntil > 0) {
      const migrated: PushAlertScheduleState = {
        firstSeenAt: Math.max(0, legacyUntil - SEVEN_DAYS_MS),
        lastDismissedAt: Math.max(0, legacyUntil - SEVEN_DAYS_MS),
        remindAt: legacyUntil,
        dismissCount: 1,
        activatedAt: null,
      }
      storage.setItem(PUSH_ALERT_SCHEDULE_KEY, JSON.stringify(migrated))
      return migrated
    }
  } catch {
    /* Private browsing / storage quota fallback */
  }
  return defaultState(now)
}

export function writePushAlertSchedule(
  state: PushAlertScheduleState,
  storage: Pick<Storage, 'setItem'> | null | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : null
): PushAlertScheduleState {
  if (storage) {
    try {
      storage.setItem(PUSH_ALERT_SCHEDULE_KEY, JSON.stringify(state))
      if (state.remindAt) {
        storage.setItem(LEGACY_PUSH_DISMISS_KEY, String(state.remindAt))
      }
    } catch {
      /* Ignore storage write errors */
    }
  }
  return state
}

/**
 * Snoozes the notification setup / reminder prompt for 7 days.
 */
export function snoozePushAlertForSevenDays(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : null,
  now = Date.now()
): PushAlertScheduleState {
  const current = readPushAlertSchedule(storage, now)
  const next: PushAlertScheduleState = {
    firstSeenAt: current.firstSeenAt || now,
    lastDismissedAt: now,
    remindAt: now + SEVEN_DAYS_MS,
    dismissCount: current.dismissCount + 1,
    activatedAt: null,
  }
  writePushAlertSchedule(next, storage)
  emitPushAlertStateChanged()
  return next
}

/**
 * Marks push notifications as enabled so reminders stop while subscribed.
 */
export function markPushAlertActivated(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : null,
  now = Date.now()
): PushAlertScheduleState {
  const current = readPushAlertSchedule(storage, now)
  const next: PushAlertScheduleState = {
    ...current,
    remindAt: null,
    activatedAt: now,
  }
  writePushAlertSchedule(next, storage)
  try {
    storage?.removeItem?.(LEGACY_PUSH_DISMISS_KEY)
  } catch {}
  emitPushAlertStateChanged()
  return next
}

/**
 * Evaluates whether the student should currently be prompted to turn on notifications,
 * and whether this prompt is a first-time Alert Setup or a 7-day follow-up reminder.
 */
export function evaluatePushPromptEligibility(
  state: PushAlertScheduleState,
  isCurrentlySubscribed: boolean,
  now = Date.now()
): { due: boolean; kind: PushPromptKind; daysSinceFirstPrompt: number } {
  const daysSinceFirstPrompt = Math.max(
    0,
    Math.floor((now - (state.firstSeenAt || now)) / (24 * 60 * 60 * 1000))
  )

  if (isCurrentlySubscribed) {
    return { due: false, kind: 'initial-setup', daysSinceFirstPrompt }
  }

  // Snoozed and 7 days have not elapsed yet
  if (state.remindAt !== null && now < state.remindAt) {
    return {
      due: false,
      kind: state.dismissCount > 0 ? 'seven-day-reminder' : 'initial-setup',
      daysSinceFirstPrompt,
    }
  }

  // If user previously dismissed (or previously activated and later turned off / lost permission)
  const isReminder =
    state.dismissCount > 0 ||
    state.activatedAt !== null ||
    daysSinceFirstPrompt >= 7

  return {
    due: true,
    kind: isReminder ? 'seven-day-reminder' : 'initial-setup',
    daysSinceFirstPrompt: isReminder ? Math.max(7, daysSinceFirstPrompt) : daysSinceFirstPrompt,
  }
}

export function emitPushAlertStateChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('campus:push-alert-state'))
  }
}

export function openPushAlertSetupModal() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('campus:open-alert-setup'))
  }
}
