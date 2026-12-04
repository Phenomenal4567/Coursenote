/**
 * Centralized feature flags for phased rollout & live platform control.
 * Pure client-safe constants/types (zero server/DB imports).
 */
export interface PlatformFeatureFlags {
  materials: boolean
  ads: boolean
  agenda: boolean
  notifications: boolean
  helpRequests: boolean
  discussions: boolean
  polls: boolean
  reactions: boolean
  replies: boolean
  bookmarks: boolean
  downloadHistory: boolean
}

export const DEFAULT_FEATURE_FLAGS: PlatformFeatureFlags = {
  materials: true,
  ads: true,
  agenda: true,
  notifications: true,
  helpRequests: true,
  discussions: true,
  polls: true,
  reactions: true,
  replies: true,
  bookmarks: true,
  downloadHistory: true,
}

export const CAMPUS_FEATURES = {
  materials: true,
  agenda: true,
  examPractice: true,
  more: true,
  notifications: true,
  helpRequests: true,
  studentVoice: true,
} as const
