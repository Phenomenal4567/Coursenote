export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

export interface PwaState {
  canInstall: boolean
  isInstalled: boolean
  isIos: boolean
  isOffline: boolean
  updateAvailable: boolean
}

type Listener = () => void

let deferredPrompt: BeforeInstallPromptEvent | null = null
let waitingWorker: ServiceWorker | null = null
let state: PwaState = {
  canInstall: false,
  isInstalled: false,
  isOffline: false,
  isIos: false,
  updateAvailable: false,
}

const listeners = new Set<Listener>()
let initialized = false
let registration: Promise<ServiceWorkerRegistration> | undefined

export async function campusWorker() {
  registration ||= navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .catch(error => { registration = undefined; throw error })
  await registration
  // Registration failures surface in Settings. Activation can stall if browser storage is unavailable.
  let timeout: number | undefined
  try {
    return await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, reject) => {
      timeout = window.setTimeout(() => reject(new Error('Worker activation timed out.')), 15000)
    })])
  } finally { window.clearTimeout(timeout) }
}

function emit() {
  listeners.forEach(fn => fn())
}

function updateState(patch: Partial<PwaState>) {
  state = { ...state, ...patch }
  emit()
}

export function getPwaState(): PwaState {
  return state
}

export function subscribePwa(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

function detectIos(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function initPwa(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  updateState({
    isInstalled: detectStandalone(),
    isIos: detectIos(),
    isOffline: !navigator.onLine,
  })

  window.addEventListener('online', () => updateState({ isOffline: false }))
  window.addEventListener('offline', () => updateState({ isOffline: true }))

  const media = window.matchMedia?.('(display-mode: standalone)')
  media?.addEventListener?.('change', e => updateState({ isInstalled: e.matches }))

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    deferredPrompt = event as BeforeInstallPromptEvent
    updateState({ canInstall: true })
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    updateState({ canInstall: false, isInstalled: true })
  })

  if ('serviceWorker' in navigator && (window.isSecureContext || window.location.hostname === 'localhost')) {
    const hadController = !!navigator.serviceWorker.controller
    let refreshing = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshing) return
      refreshing = true
      window.location.reload()
    })

    campusWorker()
      .then(reg => {
        void import('./push-client').then(m => m.reconcilePush()).catch(() => {})
        window.addEventListener('campus:profile-updated', () => {
          void import('./push-client').then(m => m.reconcilePush(true)).catch(() => {})
        })
        if (reg.waiting && navigator.serviceWorker.controller) {
          waitingWorker = reg.waiting
          updateState({ updateAvailable: true })
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing
          if (!installing) return
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = installing
              updateState({ updateAvailable: true })
            }
          })
        })

        // Periodically check for app updates when returning to the app
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            void reg.update().catch(() => {})
          }
        })
      })
      .catch(() => {
        /* App remains fully usable in standard browser mode without SW. */
      })
  }
}

export async function promptInstallApp(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable'
  const promptEvent = deferredPrompt
  await promptEvent.prompt()
  const { outcome } = await promptEvent.userChoice
  deferredPrompt = null
  updateState({ canInstall: false, isInstalled: outcome === 'accepted' || detectStandalone() })
  return outcome
}

export function applyAppUpdate(): void {
  if (waitingWorker) {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  } else if (typeof window !== 'undefined') {
    window.location.reload()
  }
}
