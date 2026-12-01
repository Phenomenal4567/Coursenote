import { useEffect, useState } from 'react'

export default function HomepageAlert({ message }: { message: string }) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const show = setTimeout(() => setVisible(true), 2000)
    const hide = setTimeout(() => setVisible(false), 7000)
    return () => { clearTimeout(show); clearTimeout(hide) }
  }, [])

  if (!visible) return null
  return (
    <aside className="homepage-alert" aria-label="Homepage alert">
      <p role="status">{message}</p>
      <button type="button" onClick={() => setVisible(false)} aria-label="Close homepage alert">Close</button>
    </aside>
  )
}
