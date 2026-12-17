// Host Dashboard endpoints (/api/host/dash/*): every number is checked against
// data this script creates for one seeded host. Run via test-all.js.
import mongoose from 'mongoose'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { loadConfig, getConfig } from '../src/modules/config/config.service.js'
import { signUserToken } from '../src/core/auth.js'
import { User } from '../src/modules/users/user.model.js'
import { Call } from '../src/modules/calls/call.model.js'
import { Live } from '../src/modules/lives/live.model.js'
import { Agency } from '../src/modules/hosts/hosts.models.js'
import { Earning, Withdrawal } from '../src/modules/earnings/earnings.models.js'
import { recordEarning } from '../src/modules/wallet/economy.service.js'
import { sweepLives } from '../src/modules/lives/lives.service.js'
import { inWorkingHours, sweepAvailability } from '../src/modules/hosts/availability.js'

const API = process.env.API || 'http://127.0.0.1:4207'
let pass = 0
const fails = []
const check = (name, ok, detail) => {
  if (ok) {
    pass++
    console.log(`  ✓ ${name}`)
  } else {
    fails.push(name)
    console.log(`  ✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ''}`)
  }
}
async function call(method, path, token, body) {
  const res = await fetch(API + '/api' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}
const r2 = n => Math.round(n * 100) / 100
const near = (a, b) => Math.abs((a || 0) - (b || 0)) < 0.02

await connectDb()
await loadConfig()
const host = await User.findOne({ phone: '9000000002' }) // seeded host (Riya)
const fan = await User.findOne({ phone: '9999999999' }) // seeded user
const T = signUserToken(host)
const id = host._id
await Promise.all([Call.deleteMany({ host: id }), Live.deleteMany({ owner: id }), Earning.deleteMany({ host: id }), Withdrawal.deleteMany({ host: id })])
await Agency.deleteMany({ code: 'DASH2026' })
const agency = await Agency.create({ name: 'Dash Agency', code: 'DASH2026', owner: 'Meena', phone: '+91 90000 22222', city: 'Pune', cut: 10, rules: 'Be on time.' })
await User.updateOne({ _id: id }, { $set: { 'host.agencyId': agency._id, 'host.agencyJoinedAt': new Date(), 'host.online': true, 'host.available': { video: true, voice: true }, 'host.dnd': false, 'host.busyMode': false } })

// ---- data: 2 audio calls (1 answered, 1 missed), 1 video call, 1 live with a gift, a chat gift, a message, a bonus
const now = Date.now()
const mk = (type, status, duration, minutes, hostNet, rating) =>
  Call.create({ caller: fan._id, host: id, type, status, rate: type === 'video' ? 40 : 20, duration, minutes, hostNet, rating, createdAt: new Date(now - 3600e3), connectedAt: duration ? new Date(now - 3600e3) : undefined })
const a1 = await mk('voice', 'ended', 125, 3, 30, 5)
await mk('voice', 'missed', 0, 0, 0, null)
const v1 = await mk('video', 'ended', 61, 2, 40, 4)
const live = await Live.create({ owner: id, mode: 'live', title: 'Dash live', status: 'ended', startedAt: new Date(now - 7200e3), endedAt: new Date(now - 5400e3), peak: 7, uniqueViewers: [fan._id], chat: [{ kind: 'text', text: 'hi' }, { kind: 'text', text: 'yo' }] })
const eA = await recordEarning(id, { source: 'voice', coins: 60, from: fan._id, fromName: 'Arjun', minutes: 3, ref: { kind: 'Call', id: a1._id } })
const eV = await recordEarning(id, { source: 'video', coins: 80, from: fan._id, fromName: 'Arjun', minutes: 2, ref: { kind: 'Call', id: v1._id } })
const eL = await recordEarning(id, { source: 'gift', coins: 100, from: fan._id, fromName: 'Arjun', detail: 'Rose', ref: { kind: 'Live', id: live._id } })
const eG = await recordEarning(id, { source: 'gift', coins: 50, from: fan._id, fromName: 'Arjun', detail: 'Teddy' })
const eM = await recordEarning(id, { source: 'chat', coins: 10, from: fan._id, fromName: 'Arjun' })
const eB = await recordEarning(id, { source: 'bonus', coins: 20, fromName: 'REBU', detail: 'Daily task' })
await Withdrawal.create({ host: id, amount: 5, fee: 0, net: 5, method: { kind: 'upi', label: 'UPI ••99' }, status: 'requested' })

console.log('\nhost dashboard')
let r = await call('GET', '/host/dash/overview', T)
const o = r.data
check('overview: host ID, counts, agency, account type', r.status === 200 && o.hostId === String(id).slice(-6).toUpperCase() && o.audioCalls === 1 && o.videoCalls === 1 && o.totalCalls === 2 && o.accountType === 'Agency host' && o.agency?.code === 'DASH2026', o)
check('overview: account status active, phone, host since', o.status?.account === 'active' && o.phone === host.phone && 'hostSince' in o, o.status)

r = await call('GET', '/host/dash/calls?type=voice&range=all', T)
check('audio calls: 1 answered, 1 missed, minutes, earnings, rating', r.data.stats.calls === 1 && r.data.stats.missed === 1 && r.data.stats.minutes === 3 && near(r.data.stats.earnings, 30) && r.data.stats.rating === 5 && r.data.items.length === 2, r.data.stats)
r = await call('GET', '/host/dash/calls?type=video&range=all', T)
check('video calls are separate from audio', r.data.stats.calls === 1 && r.data.stats.missed === 0 && near(r.data.stats.earnings, 40) && r.data.items.length === 1, r.data.stats)

r = await call('GET', '/host/dash/lives?range=all', T)
check('live: 1 session, 30 min, viewers, peak, income = the live gift', r.data.stats.sessions === 1 && r.data.stats.minutes === 30 && r.data.stats.peak === 7 && near(r.data.stats.income, eL.net) && r.data.items[0].comments === 2 && r.data.items[0].gifts === 1, r.data)

r = await call('GET', '/host/dash/gifts?range=all', T)
check('gifts: 2 gifts, coins, collection, top gifter, history with where', r.data.stats.count === 2 && r.data.stats.coins === 150 && r.data.collection.length === 2 && r.data.ranking[0]?.name === 'Arjun' && r.data.items.some(g => g.where === 'Live') && r.data.items.some(g => g.where === 'Chat'), r.data)

r = await call('GET', '/host/dash/wallet', T)
const by = r.data.all.by
check('wallet: income split audio / video / live / gift / message / bonus', near(by.audio, eA.net) && near(by.video, eV.net) && near(by.live, eL.net) && near(by.gift, eG.net) && near(by.message, eM.net) && near(by.bonus, eB.net), by)
check('wallet: today = all (everything is today), pending includes the withdrawal', near(r.data.today.net, r.data.all.net) && near(r.data.balance.pendingPayout, 5) && r.data.minWithdraw === getConfig().economy.minWithdraw, r.data.balance)

r = await call('GET', '/host/dash/transactions?filter=all', T)
check('transactions: earnings + withdrawal, each with an ID and status', r.data.total === 7 && r.data.items.some(t => t.type === 'withdrawal' && t.amount === -5 && t.status === 'pending') && r.data.items.every(t => t.txnId && t.status && t.at), r.data.items?.map(t => [t.title, t.amount, t.status]))
r = await call('GET', '/host/dash/transactions?filter=withdrawal', T)
check('filter: withdrawals only', r.data.items.length === 1 && r.data.items[0].type === 'withdrawal')
r = await call('GET', '/host/dash/transactions?filter=gift', T)
check('filter: gifts only', r.data.items.length === 2 && r.data.items.every(t => t.type === 'gift'))
r = await call('GET', '/host/dash/transactions?filter=bonus', T)
check('filter: bonus only', r.data.items.length === 1 && r.data.items[0].type === 'bonus')

r = await call('GET', '/host/dash/agency', T)
check('agency: name, code, manager, cut, rules, performance', r.data.agency?.code === 'DASH2026' && r.data.agency.manager.name === 'Meena' && r.data.agency.cut === 10 && r.data.agency.rules === 'Be on time.' && r.data.performance.rankInAgency === 1 && r.data.performance.agencyFromMe > 0, r.data)

r = await call('GET', '/host/dash/performance?period=week', T)
check('performance: calls, minutes, lives, gifts, earnings, reviews', r.data.totals.audioCalls === 1 && r.data.totals.videoCalls === 1 && r.data.totals.minutes === 5 && r.data.totals.lives === 1 && r.data.totals.gifts === 2 && r.data.series.length === 7 && r.data.reviews.length === 2, r.data.totals)

r = await call('GET', '/host/dash/rewards', T)
check('rewards: today/week/month rank, first-call badge earned', r.data.ranking.week.rank >= 1 && r.data.ranking.day.points > 0 && r.data.badges.find(b => b.key === 'first_call')?.earned === true && r.data.badges.find(b => b.key === 'calls_100')?.earned === false, r.data.ranking)

// Availability
r = await call('PATCH', '/host/dash/availability', T, { dnd: true })
check('DND on', r.status === 200 && r.data.dnd === true)
const fanT = signUserToken(fan)
await User.updateOne({ _id: fan._id }, { $set: { coins: 5000 } })
r = await call('POST', '/calls', fanT, { hostId: String(id), type: 'voice' })
check('a call to a host on Do Not Disturb is refused', r.status === 409 && r.data.error.code === 'host_offline', r.data)
r = await call('GET', `/hosts/${id}`, fanT)
check('users see her offline while on DND', r.data?.host?.host?.online === false || r.data?.user?.host?.online === false || r.data?.host?.online === false, r.data)
r = await call('PATCH', '/host/dash/availability', T, { dnd: false, busyMode: true })
r = await call('POST', '/calls', fanT, { hostId: String(id), type: 'voice' })
check('busy mode refuses calls as busy', r.status === 409 && r.data.error.code === 'host_busy', r.data)
await call('PATCH', '/host/dash/availability', T, { busyMode: false })
r = await call('PATCH', '/host/dash/availability', T, { schedule: { enabled: true, start: '18:00', end: '09:00' } })
check('working hours: end before start → 400', r.status === 400)
r = await call('PATCH', '/host/dash/availability', T, { schedule: { enabled: true, days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59', video: false, voice: true } })
check('working hours saved', r.status === 200 && r.data.schedule.enabled && r.data.schedule.voice && !r.data.schedule.video, r.data)
await User.updateOne({ _id: id }, { $set: { 'host.online': false, 'host.available': { video: false, voice: false } } })
// A moment inside her hours: the sweep switches her on for audio only.
const inside = new Date(`${new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)}T12:00:00+05:30`).getTime()
check('inWorkingHours helper', inWorkingHours({ enabled: true, days: [0, 1, 2, 3, 4, 5, 6], start: '10:00', end: '22:00', breakStart: '13:00', breakEnd: '14:00' }, inside) === true)
check('break time counts as outside', inWorkingHours({ enabled: true, days: [0, 1, 2, 3, 4, 5, 6], start: '10:00', end: '22:00', breakStart: '11:30', breakEnd: '12:30' }, inside) === false)
await sweepAvailability(inside)
let h = (await User.findById(id)).host
check('sweep: start of working hours → online for the chosen types', h.online === true && h.available.voice === true && h.available.video === false, h.available)
await sweepAvailability(inside)
await User.updateOne({ _id: id }, { $set: { 'host.available.video': true } })
await sweepAvailability(inside)
h = (await User.findById(id)).host
check('sweep: a manual change inside the hours sticks', h.available.video === true)
await call('PATCH', '/host/dash/availability', T, { schedule: { enabled: false } })

// Notification settings
r = await call('PATCH', '/host/dash/notifications', T, { gifts: false })
check('notification settings saved', r.status === 200 && r.data.prefs.gifts === false && r.data.prefs.calls === true, r.data)
r = await call('PATCH', '/host/dash/notifications', T, { nonsense: true })
check('unknown setting → 400', r.status === 400)

// Cover photo + rules pages
r = await call('PATCH', '/host/dash/profile', T, { cover: 'https://example.com/cover.jpg' })
check('cover photo saved', r.data?.cover === 'https://example.com/cover.jpg')
r = await call('GET', '/host/dash/rules', T)
check('rules list: 10 pages', r.data?.pages?.length === 10)
r = await call('GET', '/content/pages/host-rules-withdrawals')
check('rule pages exist for the app to open', r.status === 200 && /Withdrawal Rules/.test(r.data?.page?.title || ''), r.data)
r = await call('GET', '/host/dash/overview', signUserToken(fan))
check('non-hosts can’t open the dashboard', r.status === 403 || r.status === 404, r.status)

// ---- Admin control of Host IDs ---------------------------------------------------------
console.log('\nadmin control of host IDs')
{
  const lr = await call('POST', '/auth/admin/login', null, { email: 'admin@rebu.app', password: 'admin123' })
  const A = lr.data.token
  const { HostProfileEdit } = await import('../src/modules/hosts/hosts.models.js')
  await User.updateOne({ _id: id }, { $set: { 'host.online': true, 'host.available': { video: true, voice: true }, 'host.dnd': false, 'host.busyMode': false, 'host.calls': 0, 'host.busy': false } })
  const hostId6 = String(id).slice(-6).toUpperCase()
  r = await call('GET', `/admin/hosts?q=${hostId6}`, A)
  check('admin finds a host by her 6-character Host ID', r.data.items?.length === 1 && r.data.items[0].hostId === hostId6, r.data)

  r = await call('PATCH', `/admin/hosts/${id}/controls`, A, { video: false })
  check('turning a call type off needs a reason → 400', r.status === 400)
  r = await call('PATCH', `/admin/hosts/${id}/controls`, A, { video: false, reason: 'Camera rule broken' })
  check('admin disables video calls', r.status === 200 && r.data.controls.video === false && r.data.controls.audio === true, r.data)
  r = await call('GET', `/admin/hosts?q=${hostId6}`, A)
  check('hosts list shows she takes audio but not video calls now', r.data.items?.[0]?.callTypes?.voice === true && r.data.items[0].callTypes.video === false, r.data.items?.[0]?.callTypes)
  r = await call('POST', '/calls', fanT, { hostId: String(id), type: 'video' })
  check('video call to her → 409 while disabled', r.status === 409 && r.data.error.code === 'type_unavailable', r.data)
  r = await call('POST', '/calls', fanT, { hostId: String(id), type: 'voice' })
  check('audio calls still work', r.status === 201, r.data)
  if (r.data?.call?.id) await call('POST', `/calls/${r.data.call.id}/cancel`, fanT)
  r = await call('PATCH', '/host/me', T, { available: { video: true } })
  check('she can’t switch video back on herself → 403 with the reason', r.status === 403 && /Camera rule broken/.test(r.data.error.message), r.data)
  r = await call('GET', '/host/dash/availability', T)
  check('her app sees the lock and reason', r.data.disabled.video === true && r.data.disabled.reason === 'Camera rule broken', r.data.disabled)
  r = await call('PATCH', `/admin/hosts/${id}/controls`, A, { live: false, reason: 'Live warnings' })
  r = await call('POST', '/lives', T, { mode: 'live', title: 'Test' })
  check('live disabled → she can’t go live (403)', r.status === 403 && r.data.error.code === 'live_disabled', r.data)
  r = await call('PATCH', `/admin/hosts/${id}/controls`, A, { video: true, live: true })
  check('admin enables them again', r.data.controls.video && r.data.controls.live && !r.data.controls.reason, r.data)

  // Internet drops during a live: once her phone has been gone past the grace period the server ends it.
  r = await call('POST', '/lives', T, { mode: 'live', title: 'Drop test' })
  const dropId = r.data?.live?.id
  check('she can go live again', r.status === 201 && !!dropId, r.data)
  await Live.updateOne({ _id: dropId }, { $set: { ownerSeenAt: new Date(Date.now() - 5 * 60000) } })
  await sweepLives()
  const dl = await Live.findById(dropId)
  check('internet drop: the server ends her live (host_disconnected)', dl?.status === 'ended' && dl.endReason === 'host_disconnected' && !!dl.endedAt, dl && { status: dl.status, endReason: dl.endReason })

  // Per-host commission
  r = await call('PATCH', `/admin/hosts/${id}/controls`, A, { commissionPct: 25 })
  const ec = await recordEarning(id, { source: 'video', coins: 100, from: fan._id, fromName: 'Arjun', minutes: 1 })
  check('per-host commission 25% is used for her earnings', ec.commissionPct === 25, ec)
  const eb = await recordEarning(id, { source: 'bonus', coins: 10, fromName: 'REBU' })
  check('…but bonuses stay commission-free', eb.commissionPct === 0)
  await call('PATCH', `/admin/hosts/${id}/controls`, A, { commissionPct: null })
  const en = await recordEarning(id, { source: 'video', coins: 100, from: fan._id, fromName: 'Arjun', minutes: 1 })
  check('back to normal rules', en.commissionPct !== 25, en.commissionPct)

  // Rankings
  r = await call('GET', '/social/leaderboard?type=hosts&period=week', fanT)
  check('before hiding: she is on the public leaderboard', (r.data.items || []).some(x => x.user?.id === String(id)))
  await call('PATCH', `/admin/hosts/${id}/controls`, A, { rankHidden: true })
  r = await call('GET', '/social/leaderboard?type=hosts&period=week', fanT)
  check('hidden from rankings: not on the public leaderboard', !(r.data.items || []).some(x => x.id === String(id) || x.user?.id === String(id)), r.data.items?.map(x => x.id || x.user?.id))
  r = await call('GET', '/admin/hosts/performance?period=week', A)
  const me = r.data.items?.find(x => x.id === String(id))
  check('admin performance table: her calls, minutes, earnings; hidden = no rank', me && me.calls >= 1 && me.earnings > 0 && me.rank === undefined && me.rankHidden === true, me)
  await call('PATCH', `/admin/hosts/${id}/controls`, A, { rankHidden: false })
  r = await call('GET', '/admin/hosts/performance?period=week&sort=earnings', A)
  check('…shown again and ranked', r.data.items?.find(x => x.id === String(id))?.rank >= 1)
  const asc = (await call('GET', '/admin/hosts/performance?period=week&sort=earnings&dir=asc&limit=100', A)).data.items
  const desc = (await call('GET', '/admin/hosts/performance?period=week&sort=earnings&dir=desc&limit=100', A)).data.items
  check('performance sorts both ways', asc.length > 1 && asc[0].earnings <= asc[asc.length - 1].earnings && desc[0].earnings >= desc[desc.length - 1].earnings)
  const lvl = me.level
  r = await call('GET', `/admin/hosts/performance?period=week&level=${lvl}`, A)
  check('level filter keeps only that level', r.data.items.length >= 1 && r.data.items.every(x => x.level === lvl), r.data.items.map(x => x.level))
  r = await call('GET', `/admin/hosts/performance?period=week&q=${hostId6.toLowerCase()}`, A)
  check('performance search by Host ID', r.data.items.length === 1 && r.data.items[0].id === String(id))
  r = await call('GET', `/admin/hosts/${id}/performance?period=month`, A)
  check('admin sees her performance report', r.status === 200 && r.data.series?.length === 30 && r.data.totals.audioCalls >= 1, r.data.totals)

  // Warning
  r = await call('POST', `/admin/hosts/${id}/warn`, A, { message: 'Please keep your face visible on video calls.' })
  check('admin sends a warning', r.status === 201)
  r = await call('GET', '/host/dash/overview', T)
  check('…it shows in her Account status', r.data.status.warnings.some(w => /face visible/.test(w.message) && w.where === 'From the REBU team'), r.data.status.warnings)
  r = await call('GET', `/admin/hosts/${id}`, A)
  check('…and on her admin page with the controls', r.data.host.warnings?.[0]?.message?.includes('face visible') && r.data.host.controls?.audio === true, r.data.host.controls)

  // Profile edit approval
  await HostProfileEdit.deleteMany({ host: id })
  const before = (await User.findById(id)).host.displayName
  r = await call('PATCH', '/me', T, { name: 'Riya Sharma', bio: 'New bio here' })
  check('host edits her profile → waits for approval', r.data.profileEdit === 'pending', r.data.profileEdit)
  r = await call('GET', `/hosts/${id}`, fanT)
  const pubName = r.data?.host?.name || r.data?.user?.name || r.data?.name
  check('users still see the approved name', pubName === before, pubName)
  r = await call('GET', '/admin/host-edits?status=pending', A)
  const ed = r.data.items?.find(x => x.host.id === String(id))
  check('admin sees the change with before / after', ed && ed.after.name === 'Riya Sharma' && ed.before.name === before && ed.after.bio === 'New bio here', ed)
  r = await call('GET', '/admin/badges', A)
  check('sidebar counter includes waiting profile edits', r.data.pendingEdits >= 1, r.data)
  r = await call('POST', `/admin/host-edits/${ed.id}/approve`, A)
  check('approve → public profile updated', r.status === 200 && (await User.findById(id)).host.displayName === 'Riya Sharma' && !(await User.findById(id)).host.edit?.status)
  r = await call('POST', `/admin/host-edits/${ed.id}/approve`, A)
  check('can’t approve twice → 409', r.status === 409)
  r = await call('PATCH', '/me', T, { name: 'RiyaCallMe9876543210x' })
  r = await call('PATCH', '/me', T, { name: 'Riya S' })
  const ed2 = (await call('GET', '/admin/host-edits?status=pending', A)).data.items?.find(x => x.host.id === String(id))
  check('a newer change replaces the older pending one', ed2?.after.name === 'Riya S' && (await HostProfileEdit.countDocuments({ host: id, status: 'pending' })) === 1, ed2)
  r = await call('POST', `/admin/host-edits/${ed2.id}/reject`, A, {})
  check('reject needs a reason → 400', r.status === 400)
  r = await call('POST', `/admin/host-edits/${ed2.id}/reject`, A, { reason: 'Use your real first name' })
  let hh = (await User.findById(id)).host
  check('reject → name unchanged, she sees the reason', hh.displayName === 'Riya Sharma' && hh.edit.status === 'rejected' && hh.edit.reason === 'Use your real first name', hh.edit)
  // Approval switched off in settings → edits go live at once.
  const cfg = (await call('GET', '/admin/config', A)).data.config.settings
  await call('PUT', '/admin/config/settings', A, { ...cfg, hostApply: { ...cfg.hostApply, editApproval: false } })
  r = await call('PATCH', '/me', T, { bio: 'Live straight away' })
  hh = (await User.findById(id)).host
  check('approval off → change applies immediately', r.data.profileEdit === 'applied' && hh.bio === 'Live straight away', r.data.profileEdit)
  await call('PUT', '/admin/config/settings', A, cfg)
  await HostProfileEdit.deleteMany({ host: id })
  await User.updateOne({ _id: id }, { $set: { 'host.displayName': before }, $unset: { 'host.warnings': 1, 'host.edit': 1 } })
}

// Clean up
await Promise.all([Call.deleteMany({ host: id }), Live.deleteMany({ owner: id }), Earning.deleteMany({ host: id }), Withdrawal.deleteMany({ host: id }), Agency.deleteMany({ code: 'DASH2026' })])
await User.updateOne({ _id: id }, { $set: { 'host.agencyId': null }, $unset: { 'host.cover': 1, notifPrefs: 1 } })

console.log(`\n${pass} passed, ${fails.length} failed`)
if (fails.length) console.log('Failed:\n - ' + fails.join('\n - '))
await disconnectDb()
process.exit(fails.length ? 1 : 0)
