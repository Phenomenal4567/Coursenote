import { useEffect, useState } from 'react'
import { campusFetch } from '../lib/campus-client'

type State = 'loading'|'unsupported'|'setup'|'off'|'on'|'blocked'|'error'
export default function PushPreferences() {
  const [state,setState] = useState<State>('loading')
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [publicKey,setPublicKey] = useState('')
  const [worker,setWorker] = useState<ServiceWorkerRegistration|null>(null)
  const [reload,setReload] = useState(0)
  useEffect(()=>{
    let current=true
    async function check() {
      if (!window.isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        if(current) setState('unsupported')
        return
      }
      const config = await campusFetch<{publicKey:string|null;subscribed:boolean}>('/api/campus/push')
      if(!current) return
      if(!config.publicKey) {setState('setup');return}
      setPublicKey(config.publicKey)
      const registration = await navigator.serviceWorker.register('/sw.js',{scope:'/'})
      await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()
      if(!current) return
      setWorker(registration)
      setState(Notification.permission==='denied' ? 'blocked' : subscription && config.subscribed ? 'on' : 'off')
    }
    check().catch(()=>{if(current)setState('error')})
    return ()=>{current=false}
  },[reload])

  async function toggle() {
    if (!worker || busy) return
    setBusy(true);setMessage('')
    try {
      if(state==='on') {
        await campusFetch('/api/campus/push',{},'DELETE')
        const sub=await worker.pushManager.getSubscription()
        if(sub) await sub.unsubscribe()
        setState('off')
      } else {
        const permission=await Notification.requestPermission()
        if(permission!=='granted'){setState(permission==='denied'?'blocked':'off');return}
        const sub=await worker.pushManager.getSubscription() || await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey})
        await campusFetch('/api/campus/push',sub.toJSON())
        setState('on')
      }
    } catch {setMessage('Could not update notifications. Check this browser’s notification settings and try again.')}
    finally {setBusy(false)}
  }
  const copy:Record<State,string> = {
    loading:'Checking notification settings…', unsupported:'Use a browser that supports Web Push. On iPhone or iPad with iOS 16.4 or later, choose Share → Add to Home Screen, then open Campus from that icon.',
    setup:'Push delivery has not been enabled for this deployment. Updates are available in your inbox.',
    off:'Receive campus alerts, agenda updates for your academic group, and private reply alerts on this device.',
    on:'This device is subscribed to campus updates.', blocked:'Notifications are blocked. Allow notifications in your browser or device settings to subscribe.',
    error:'Notification settings could not be loaded.',
  }
  return <section className="campus-panel"><h2>Device notifications</h2><p>{copy[state]}</p>
    {(state==='on'||state==='off') && <button type="button" disabled={busy} onClick={toggle}>{busy?'Updating…':state==='on'?'Turn off notifications':'Enable notifications'}</button>}
    {(state==='error'||state==='blocked') && <button type="button" onClick={()=>setReload(n=>n+1)}>Check again</button>}
    {message && <p role="alert">{message}</p>}</section>
}
