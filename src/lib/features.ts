/**
 * Centralized feature flags for phased rollout.
 * Only sections with complete, verified functionality are enabled in student navigation.
 */
export const CAMPUS_FEATURES = {
  materials: true,
  agenda: true,
  examPractice: true,
  more: true,
  // Enabled in Phases 6 & 7 once backed by full UI + migrations
  notifications: false,
  helpRequests: false,
  studentVoice: false,
} as const
