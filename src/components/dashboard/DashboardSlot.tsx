import type { ReactNode } from 'react'

/**
 * Reusable dashboard extension slot for upcoming Phase 6 & Phase 7 modules
 * (Student Polls, Unread Notifications, Administrator Responses).
 * Renders nothing unless active children are supplied, avoiding placeholder UI.
 */
export default function DashboardSlot({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children?: ReactNode
}) {
  if (!children) return null
  return (
    <section className="dash-section">
      <div className="dash-section-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
