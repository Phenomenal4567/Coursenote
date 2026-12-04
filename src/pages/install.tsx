import { useEffect, useState } from 'react'
import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import { brand } from '../lib/brand'
import { getPwaState, promptInstallApp, subscribePwa, type PwaState } from '../lib/pwa'

export default function InstallPage() {
  const [pwa, setPwa] = useState<PwaState>(getPwaState)
  const [installMsg, setInstallMsg] = useState('')

  useEffect(() => {
    setPwa(getPwaState())
    return subscribePwa(() => setPwa(getPwaState()))
  }, [])

  async function handleInstall() {
    setInstallMsg('')
    const outcome = await promptInstallApp()
    if (outcome === 'accepted') {
      setInstallMsg(`${brand.name} is being installed to your device.`)
    } else if (outcome === 'dismissed') {
      setInstallMsg('Installation cancelled. You can install anytime from this page or your browser menu.')
    } else {
      setInstallMsg('Use your browser menu below to install MELNEST Campus.')
    }
  }

  return (
    <CampusLayout title={`Install ${brand.name}`}>
      <p className="campus-muted">
        {brand.statement} Install {brand.name} on your home screen for a fast, full-screen app experience — or keep using it in your regular browser anytime.
      </p>

      <section className="campus-panel">
        <h2>Installation status</h2>
        {pwa.isInstalled ? (
          <p style={{ color: 'var(--success)', fontWeight: 600 }}>
            ✓ {brand.name} is already running in standalone app mode on this device.
          </p>
        ) : pwa.canInstall ? (
          <>
            <p>Your browser supports one-tap installation.</p>
            <button type="button" className="primary" onClick={() => void handleInstall()}>
              Install {brand.name}
            </button>
          </>
        ) : (
          <p className="campus-muted">
            Follow the instructions below for your device to add {brand.name} to your Home Screen or desktop.
          </p>
        )}
        {installMsg && (
          <p role="status" style={{ marginTop: '.65rem', fontWeight: 500 }}>
            {installMsg}
          </p>
        )}
      </section>

      <div className="campus-grid">
        <section className="campus-panel">
          <h2>iPhone &amp; iPad (Safari)</h2>
          <ol className="install-steps">
            <li>Open {brand.name} in <strong>Safari</strong> (iOS / iPadOS requires Safari for Home Screen apps).</li>
            <li>Tap the <strong>Share</strong> button at the bottom (or top on iPad) of the Safari toolbar.</li>
            <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
            <li>Tap <strong>Add</strong> in the top-right corner. Launch {brand.name} from the purple icon on your Home Screen.</li>
          </ol>
        </section>

        <section className="campus-panel">
          <h2>Android (Chrome / Edge)</h2>
          <ol className="install-steps">
            <li>Tap the <strong>Install</strong> button above when shown, or tap the browser menu (<strong>⋮</strong>) in the top-right corner.</li>
            <li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
            <li>Confirm by tapping <strong>Install</strong>. {brand.name} will open full-screen without the browser address bar.</li>
          </ol>
        </section>

        <section className="campus-panel">
          <h2>Windows &amp; macOS (Desktop)</h2>
          <ol className="install-steps">
            <li>In <strong>Chrome</strong> or <strong>Microsoft Edge</strong>, click the <strong>Install</strong> icon inside the right side of the address bar (or open the browser menu → <strong>Apps → Install {brand.name}</strong>).</li>
            <li>In <strong>Safari on macOS</strong>, choose <strong>File → Add to Dock</strong>.</li>
          </ol>
        </section>
      </div>

      <p className="campus-muted">
        <Link href="/more">← Back to More</Link>
      </p>
    </CampusLayout>
  )
}
