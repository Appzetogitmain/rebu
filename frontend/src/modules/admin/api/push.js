// Browser notifications for this admin (server side: backend adminPush.js).
// Firebase loads only when someone uses them.
import { api } from './client'

const env = import.meta.env
const VAPID_KEY = env.VITE_FIREBASE_VAPID_KEY
const ON_KEY = 'rebu.admin.push'

const supported = () => !!VAPID_KEY && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** 'unsupported' | 'blocked' | 'on' | 'off' */
export function pushState() {
  if (!supported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  return Notification.permission === 'granted' && localStorage.getItem(ON_KEY) ? 'on' : 'off'
}

async function messaging() {
  const [{ getApps, initializeApp }, m] = await Promise.all([import('firebase/app'), import('firebase/messaging')])
  const app =
    getApps()[0] ||
    initializeApp({
      apiKey: env.VITE_FIREBASE_API_KEY,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      messagingSenderId: env.VITE_FIREBASE_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    })
  return { m, instance: m.getMessaging(app) }
}

/** Ask (needs a click the first time), then tell the server where to push. */
export async function enablePush() {
  if ((await Notification.requestPermission()) !== 'granted') return pushState()
  const { m, instance } = await messaging()
  await navigator.serviceWorker.register('/admin-push-sw.js')
  const serviceWorkerRegistration = await navigator.serviceWorker.ready
  const token = await m.getToken(instance, { vapidKey: VAPID_KEY, serviceWorkerRegistration })
  await api.put('/admin/me/push', { token })
  localStorage.setItem(ON_KEY, '1')
  return 'on'
}

/** Also on sign-out: deleting the token stops pushes even without a valid session. */
export async function disablePush() {
  if (pushState() !== 'on') return pushState()
  localStorage.removeItem(ON_KEY)
  const { m, instance } = await messaging()
  await m.deleteToken(instance)
  return pushState()
}
