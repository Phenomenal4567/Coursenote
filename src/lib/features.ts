/**
 * Centralized feature flags for phased rollout.
 * Only sections with complete, verified functionality are enabled in student navigation.
 */
export const CAMPUS_FEATURES = {
  materials: true,
  agenda: true,
  examPractice: true,
  more: true,
  // Phases 6 & 7 enabled
  notifications: true,
  helpRequests: true,
  studentVoice: true,
} as const
