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

// Clean up
await Promise.all([Call.deleteMany({ host: id }), Live.deleteMany({ owner: id }), Earning.deleteMany({ host: id }), Withdrawal.deleteMany({ host: id }), Agency.deleteMany({ code: 'DASH2026' })])
await User.updateOne({ _id: id }, { $set: { 'host.agencyId': null }, $unset: { 'host.cover': 1, notifPrefs: 1 } })

console.log(`\n${pass} passed, ${fails.length} failed`)
if (fails.length) console.log('Failed:\n - ' + fails.join('\n - '))
await disconnectDb()
process.exit(fails.length ? 1 : 0)
