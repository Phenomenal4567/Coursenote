export default function AdminSkeleton({
  cards = 4,
  rows = 4,
}: {
  cards?: number
  rows?: number
}) {
  return (
    <div className="admin-skeleton-wrap" role="status" aria-live="polite" aria-label="Loading dashboard data">
      {cards > 0 && (
        <div className="ads-admin-grid">
          {Array.from({ length: cards }).map((_, i) => (
            <div key={i} className="ads-stat-card">
              <div className="skel" style={{ height: '11px', width: '58%', marginBottom: '.55rem' }} />
              <div className="skel" style={{ height: '24px', width: '38%' }} />
            </div>
          ))}
        </div>
      )}
      {rows > 0 && (
        <div className="campus-panel" style={{ display: 'grid', gap: '.75rem' }}>
          <div className="skel" style={{ height: '16px', width: '32%' }} />
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="skel" style={{ height: '42px', width: '100%', borderRadius: '8px' }} />
          ))}
        </div>
      )}
    </div>
  )
}
