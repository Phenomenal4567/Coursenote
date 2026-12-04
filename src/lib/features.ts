/**
 * Centralized feature flags for phased rollout.
 * Only sections with complete, verified functionality are enabled in student navigation.
 */
export const CAMPUS_FEATURES = {
  materials: true,
  agenda: true,
  examPractice: true,
  more: true,
  // Phase 6 enabled; Phase 7 enabled once backed by full UI + migrations
  notifications: true,
  helpRequests: false,
  studentVoice: false,
} as const
