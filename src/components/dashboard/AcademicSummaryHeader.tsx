import Link from 'next/link'
import { brand } from '../../lib/brand'

interface Props {
  hasProfile: boolean
  universityShort: string
  college: string
  collegeCode: string
  department: string
  programme: string
  level: string
  onOpenOnboarding?: () => void
}

export default function AcademicSummaryHeader({
  hasProfile,
  universityShort,
  college,
  collegeCode,
  department,
  programme,
  level,
  onOpenOnboarding,
}: Props) {
  if (!hasProfile) {
    return (
      <section className="dash-context-card" aria-label="Campus profile">
        <div className="dash-context-top">
          <span className="dash-uni-badge">{brand.name}</span>
          {onOpenOnboarding && (
            <button type="button" className="dash-context-action" onClick={onOpenOnboarding}>
              Set up my group
            </button>
          )}
        </div>
        <h1 className="dash-heading">{brand.tagline}</h1>
        <p className="dash-sub">
          {brand.statement} Choose your department and level for a tailored campus feed.
        </p>
      </section>
    )
  }

  return (
    <section className="dash-context-card" aria-label="Your academic group">
      <div className="dash-context-top">
        <span className="dash-uni-badge">
          {universityShort || 'LASUSTECH'}
          {collegeCode ? ` · ${collegeCode}` : ''}
          {level ? ` · ${level}L` : ''}
        </span>
        <div className="dash-context-links">
          <Link href="/materials?tab=all" className="dash-context-action subtle">
            Browse other groups
          </Link>
          <Link href="/preferences" className="dash-context-action">
            Change
          </Link>
        </div>
      </div>

      <h1 className="dash-heading">{department}</h1>
      <p className="dash-sub">
        {programme && programme !== department ? `${programme} · ` : ''}
        {college} · {level} Level
      </p>
    </section>
  )
}
