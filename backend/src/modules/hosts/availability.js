// Host Dashboard → Availability: working hours and auto-offline, applied once a minute.
//  - Working hours: when her hours (or the end of a break) start, she is switched on for the
//    call types she chose; when they end (or a break starts) she goes offline. Changes she makes
//    by hand in between stick until the next start/end.
//  - Auto-offline: if her app has been closed longer than she chose, she goes offline.
import { User } from '../users/user.model.js'
import { awayMs, toUser } from '../../core/realtime.js'
import { onShutdown, onStartup } from '../../hooks.js'

const IST = 330 * 60000

/** IST weekday (0 = Sunday) and "HH:MM" for a time. */
export function istClock(now = Date.now()) {
  const d = new Date(now + IST)
  return { day: d.getUTCDay(), hm: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}` }
}

/** Is this moment inside her working hours (and not in her break)? */
export function inWorkingHours(s, now = Date.now()) {
  if (!s?.enabled) return false
  const { day, hm } = istClock(now)
  if (!(s.days || []).includes(day)) return false
  if (!(hm >= s.start && hm < s.end)) return false
  if (s.breakStart && s.breakEnd && hm >= s.breakStart && hm < s.breakEnd) return false
  return true
}

export async function sweepAvailability(now = Date.now()) {
  let changed = 0
  // Working hours
  const scheduled = await User.find({ 'host.approved': true, 'host.status': 'active', status: 'active', 'host.schedule.enabled': true }, { host: 1 }).lean()
  for (const u of scheduled) {
    const s = u.host.schedule
    const state = inWorkingHours(s, now) ? 'in' : 'out'
    if (s.lastState === state) continue
    const on = state === 'in'
    const video = on && s.video !== false && !u.host.adminOff?.video
    const voice = on && s.voice !== false && !u.host.adminOff?.voice
    await User.updateOne(
      { _id: u._id },
      { $set: { 'host.schedule.lastState': state, 'host.online': video || voice, 'host.available.video': video, 'host.available.voice': voice } },
    )
    // Her app shows the change straight away.
    toUser(u._id, 'host:availability', { online: video || voice, available: { video, voice }, reason: on ? 'working_hours_start' : 'working_hours_end' })
    changed++
  }
  // Auto-offline when the app has been closed too long
  const online = await User.find({ 'host.approved': true, 'host.online': true, 'host.autoOfflineMins': { $gt: 0 } }, { 'host.autoOfflineMins': 1 }).lean()
  for (const u of online) {
    if (awayMs(u._id) < u.host.autoOfflineMins * 60000) continue
    const r = await User.updateOne({ _id: u._id, 'host.calls': { $in: [0, null] } }, { $set: { 'host.online': false, 'host.available.video': false, 'host.available.voice': false } })
    if (r.modifiedCount) toUser(u._id, 'host:availability', { online: false, available: { video: false, voice: false }, reason: 'auto_offline' })
    changed++
  }
  return changed
}

let timer = null
onStartup(() => {
  timer = setInterval(() => sweepAvailability().catch(e => console.error('[availability] sweep', e.message)), 60_000)
})
onShutdown(() => clearInterval(timer))
