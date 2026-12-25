// Phone push through Firebase Cloud Messaging (HTTP v1). Needs a service
// account (FCM_SERVICE_ACCOUNT); without one, sendPush() is a quiet no-op so
// dev and tests run unchanged.
import crypto from 'node:crypto'
import fs from 'node:fs'
import { env } from '../config/env.js'

let account = null
function loadAccount() {
  if (account !== null) return account
  const raw = env.fcmServiceAccount.trim()
  try {
    account = raw ? JSON.parse(raw.startsWith('{') ? raw : fs.readFileSync(raw, 'utf8')) : false
  } catch (e) {
    console.error('[push] FCM_SERVICE_ACCOUNT is not valid JSON or a readable file:', e.message)
    account = false
  }
  return account
}

export const pushEnabled = () => !!loadAccount()

const b64url = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url')

// Tests point this at a local stand-in for Google.
const FCM_API = process.env.FCM_API_URL || 'https://fcm.googleapis.com'

// OAuth access token from a self-signed JWT, cached until shortly before expiry.
let cached = { token: null, until: 0 }
async function accessToken() {
  if (cached.token && Date.now() < cached.until) return cached.token
  const a = loadAccount()
  const now = Math.floor(Date.now() / 1000)
  const head = b64url({ alg: 'RS256', typ: 'JWT' })
  const claims = b64url({
    iss: a.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${claims}`), a.private_key).toString('base64url')
  const r = await fetch(a.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${sig}` }),
  })
  const j = await r.json()
  if (!r.ok) throw new Error(`FCM auth failed: ${j.error_description || j.error || r.status}`)
  cached = { token: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 }
  return cached.token
}

/**
 * Send one push. `data` values must be strings (FCM rule) — we stringify.
 * urgent: high priority with a short life, for incoming calls.
 * promo: offers and announcements; may wait until the phone wakes up by itself.
 * tag: a newer push with the same tag replaces the older one in the tray.
 * dataOnly: Android shows nothing itself; the app wakes up and rings (title and
 * body travel in `data`). A normal push would only be a silent line in the tray.
 * ttlSecs: drop the push if the phone can't be reached within this time.
 * Returns 'sent' | 'skipped' | 'invalid_token' | 'failed'.
 */
export async function sendPush(token, { title, body, data = {}, urgent = false, promo = false, tag, dataOnly = false, ttlSecs = urgent ? 30 : 86400 }) {
  if (!token || !pushEnabled()) return 'skipped'
  const a = loadAccount()
  const show = title && !dataOnly
  const fields = dataOnly ? { title: title || '', body: body || '', ...data } : data
  try {
    const r = await fetch(`${FCM_API}/v1/projects/${a.project_id}/messages:send`, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${await accessToken()}` },
      body: JSON.stringify({
        message: {
          token,
          notification: show ? { title, body } : undefined,
          data: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])),
          android: {
            priority: promo ? 'NORMAL' : 'HIGH',
            ttl: `${ttlSecs}s`,
            // Channels and the sound live in the app (CallAlerts.kt); `sound` is for Android 7.
            notification: show ? { channel_id: promo ? 'offers_v1' : 'activity_v1', sound: 'notify_chime', tag } : undefined,
          },
          apns: { headers: { 'apns-priority': promo ? '5' : '10' } },
        },
      }),
    })
    if (r.ok) return 'sent'
    const j = await r.json().catch(() => ({}))
    const code = j.error?.details?.find(d => d.errorCode)?.errorCode || j.error?.status
    // INVALID_ARGUMENT can also mean a bad message (too long…): keep the token then.
    const badToken = code === 'INVALID_ARGUMENT' && /registration token/i.test(j.error?.message || '')
    if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH' || badToken) return 'invalid_token'
    console.error('[push] send failed', r.status, code || '')
    return 'failed'
  } catch (e) {
    console.error('[push] send error', e.message)
    return 'failed'
  }
}
