import type { AudienceGroup } from './targeting'

export const CAMPAIGN_TASK_KINDS = [
  'visit',
  'view',
  'download',
  'copy',
  'share',
  'custom',
] as const

export type CampaignTaskKind = (typeof CAMPAIGN_TASK_KINDS)[number]

export const TASK_KIND_LABELS: Record<CampaignTaskKind, string> = {
  visit: 'Visit external website',
  view: 'View promotional advertisement',
  download: 'Download promotional flyer',
  copy: 'Copy promotional text',
  share: 'Share promotional content',
  custom: 'Custom task',
}

export interface CampaignTask {
  id: string
  kind: CampaignTaskKind
  label: string
  instructions: string
  url?: string
  copyText?: string
  required: boolean
}

export interface CampaignRecord {
  id: string
  title: string
  description: string
  instructions: string
  image_path: string | null
  external_url: string
  tasks: CampaignTask[]
  audience: AudienceGroup
  audiences: AudienceGroup[]
  starts_at: string | null
  ends_at: string | null
  enabled: boolean
  paused: boolean
  archived: boolean
  duration_minutes: number
  revision: number
  created_at: string
  updated_at?: string
}

export interface AdSettings {
  ads: boolean
  legacy_ad: boolean
  retain_grants: boolean
  grant_cutoff: string
}

export interface SyncedGrant {
  campaignId: string
  revision: number
  grantedAt: string
  expiresAt: string
}

export interface UnifiedAccessState {
  mode: 'open' | 'campaign' | 'legacy'
  adsEnabled: boolean
  unlocked: boolean
  exempt?: boolean
  expiresAt: string | null
  checkedAt: string
  /** Legacy EaseFlow step when mode === 'legacy' */
  step: 'copy' | 'leave' | 'confirm'
  /** Active campaign details when mode === 'campaign' */
  campaign?: {
    id: string
    title: string
    description: string
    instructions: string
    imageUrl: string | null
    externalUrl: string
    tasks: CampaignTask[]
    durationMinutes: number
    revision: number
  } | null
  completedTaskIds?: string[]
}

export interface CampaignMetricRow {
  campaign_id: string
  title: string
  impressions: number
  clicks: number
  task_completions: number
  grants_issued: number
  active_grants: number
  expired_grants: number
}

export interface GroupMetricRow {
  college_id: string
  department_id: string
  level: string
  impressions: number
  clicks: number
  task_completions: number
  grants_issued: number
}

export const DURATION_PRESETS = [
  { label: '30 minutes', minutes: 30 },
  { label: '1 hour', minutes: 60 },
  { label: '24 hours', minutes: 1440 },
  { label: '3 days', minutes: 4320 },
  { label: '7 days', minutes: 10080 },
  { label: '14 days', minutes: 20160 },
  { label: '30 days', minutes: 43200 },
] as const

export type DurationUnit = 'minutes' | 'hours' | 'days' | 'weeks'

export function durationToMinutes(amount: number, unit: DurationUnit): number {
  const n = Math.floor(Number(amount))
  if (!Number.isFinite(n) || n < 1) return 0
  let mins = 0
  switch (unit) {
    case 'minutes':
      mins = n
      break
    case 'hours':
      mins = n * 60
      break
    case 'days':
      mins = n * 1440
      break
    case 'weeks':
      mins = n * 10080
      break
  }
  return mins > 525600 ? 0 : mins
}

export function formatDurationMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 1) return '0 minutes'
  if (minutes % 10080 === 0) {
    const w = minutes / 10080
    return `${w} week${w === 1 ? '' : 's'}`
  }
  if (minutes % 1440 === 0) {
    const d = minutes / 1440
    return `${d} day${d === 1 ? '' : 's'}`
  }
  if (minutes % 60 === 0) {
    const h = minutes / 60
    return `${h} hour${h === 1 ? '' : 's'}`
  }
  return `${minutes} minute${minutes === 1 ? '' : 's'}`
}

export function formatRemainingDuration(expiresAtIso: string | null | undefined, nowMs = Date.now()): string {
  if (!expiresAtIso) return ''
  const diffMs = Date.parse(expiresAtIso) - nowMs
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Expired'
  const totalMins = Math.ceil(diffMs / 60_000)
  const days = Math.floor(totalMins / 1440)
  const hours = Math.floor((totalMins % 1440) / 60)
  const mins = totalMins % 60
  if (days > 0) return hours > 0 ? `${days}d ${hours}h remaining` : `${days}d remaining`
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m remaining` : `${hours}h remaining`
  return `${mins}m remaining`
}

export function campaignImageUrl(imagePath: string | null | undefined, download = false): string | null {
  if (!imagePath || !/^campaigns\/[0-9a-f-]{36}\.(png|jpe?g|webp)$/i.test(imagePath)) return null
  return `/api/campus/campaign-image?path=${encodeURIComponent(imagePath)}${download ? '&download=1' : ''}`
}

export function normalizeCampaignTasks(raw: unknown): CampaignTask[] {
  if (!Array.isArray(raw)) return []
  const result: CampaignTask[] = []
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return
    const obj = item as Record<string, unknown>
    const kind = CAMPAIGN_TASK_KINDS.includes(obj.kind as CampaignTaskKind)
      ? (obj.kind as CampaignTaskKind)
      : 'custom'
    const id =
      typeof obj.id === 'string' && /^[a-zA-Z0-9_-]{2,48}$/.test(obj.id)
        ? obj.id
        : `task-${idx + 1}`
    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 120)
        : TASK_KIND_LABELS[kind]
    const instructions =
      typeof obj.instructions === 'string'
        ? obj.instructions.trim().slice(0, 1200)
        : typeof obj.text === 'string'
        ? obj.text.trim().slice(0, 1200)
        : ''
    const url = typeof obj.url === 'string' && obj.url.trim() ? obj.url.trim().slice(0, 2048) : undefined
    const copyText =
      typeof obj.copyText === 'string' && obj.copyText.trim()
        ? obj.copyText.trim().slice(0, 2000)
        : undefined
    const required = obj.required !== false
    result.push({ id, kind, label, instructions, url, copyText, required })
  })
  return result
}
