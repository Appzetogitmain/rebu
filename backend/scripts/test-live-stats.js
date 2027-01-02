// Live Streaming dashboard numbers, checked against real app traffic rather
// than hand-made rows: more comments than chat[] keeps, a bulk (x5) gift, and
// an ongoing live that must not report time from outside the chosen range.
// Run via test-all.js.
import { connectDb, disconnectDb } from '../src/config/db.js'
import { loadConfig, getConfig } from '../src/modules/config/config.service.js'
import { signUserToken } from '../src/core/auth.js'
import { User } from '../src/modules/users/user.model.js'
import { Live } from '../src/modules/lives/live.model.js'
import { Earning } from '../src/modules/earnings/earnings.models.js'
import { creditCoins } from '../src/modules/wallet/economy.service.js'

const API = process.env.API || 'http://127.0.0.1:4209'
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

await connectDb()
await loadConfig()
const host = await User.findOne({ phone: '9000000002' }) // seeded host (Riya)
const fan = await User.findOne({ phone: '9999999999' }) // seeded user
const T = signUserToken(host)
const F = signUserToken(fan)
await Promise.all([Live.deleteMany({ owner: host._id }), Earning.deleteMany({ host: host._id })])
await creditCoins(fan._id, 500000, { type: 'admin_adjust', title: 'test float' })

console.log('\nlive streaming stats')

// ---- a real live: 60 comments and one x5 gift --------------------------------
const started = await call('POST', '/lives', T, { mode: 'live', title: 'Stats live', allowGuests: true })
const liveId = started.data?.live?.id || started.data?.live?._id
check('live started', started.status === 201 && !!liveId, started.data)
await call('POST', `/lives/${liveId}/join`, F)

const CHAT_KEEP = 50
const COMMENTS = 60
for (let i = 0; i < COMMENTS; i++) await call('POST', `/lives/${liveId}/chat`, F, { text: `comment ${i + 1}` })

const gift = (getConfig().gifts || []).find(g => g.active !== false)
const QTY = 5
const sent = await call('POST', '/gifts', F, { toId: String(host._id), giftKey: gift.key, quantity: QTY, context: { type: 'live', id: liveId } })
check('x5 gift sent', sent.status === 201 && sent.data.quantity === QTY, sent.data)

const stored = await Live.findById(liveId).lean()
check(`chat[] really is capped at ${CHAT_KEEP} (the bug's cause)`, stored.chat.length <= CHAT_KEEP, stored.chat.length)

await call('POST', `/lives/${liveId}/end`, T)

let r = await call('GET', '/host/dash/lives?range=all', T)
let item = r.data.items[0]
check(`comments = all ${COMMENTS}, not the ${CHAT_KEEP} chat[] keeps`, item.comments === COMMENTS, { got: item.comments, chatKept: stored.chat.length })
check(`a x5 gift counts as ${QTY} gift units, not 1`, item.gifts === QTY && r.data.stats.gifts === QTY, { item: item.gifts, stats: r.data.stats.gifts })
check('income = the net of what was actually paid', Math.abs(r.data.stats.income - item.income) < 0.01 && item.income > 0, r.data.stats)

// gifts/income still agree with the earnings ledger (the money source of truth)
const ledger = await Earning.aggregate([{ $match: { host: host._id, 'ref.kind': 'Live', status: { $ne: 'reversed' } } }, { $group: { _id: null, net: { $sum: '$net' } } }])
check('live income matches the earnings ledger exactly', Math.abs(r.data.stats.income - ledger[0].net) < 0.01, { stats: r.data.stats.income, ledger: ledger[0].net })

// ---- an ongoing live must not leak time outside the range --------------------
const IST = 330 * 60000
const istMidnight = t => new Date(Math.floor((t + IST) / 864e5) * 864e5 - IST)
const todayStart = istMidnight(Date.now()).getTime()
await Live.deleteMany({ owner: host._id })
await Earning.deleteMany({ host: host._id })
// Started 90 min before midnight and never ended: only those 90 min are "yesterday".
await Live.create({ owner: host._id, mode: 'live', title: 'Runaway', status: 'live', startedAt: new Date(todayStart - 90 * 60000), peak: 3, uniqueViewers: [fan._id] })

r = await call('GET', '/host/dash/lives?range=yesterday', T)
check('an unfinished live stops at midnight: 90 min, not hours of overspill', r.data.stats.minutes === 90, r.data.stats)
check('"Time live" splits as 1h 30m', r.data.stats.hours === 1 && r.data.stats.restMinutes === 30, r.data.stats)
check('hours/restMinutes always add back up to minutes', r.data.stats.hours * 60 + r.data.stats.restMinutes === r.data.stats.minutes, r.data.stats)

// A room (party) is not a live broadcast: both screens must agree.
await Live.create({ owner: host._id, mode: 'party', title: 'Room', status: 'ended', startedAt: new Date(todayStart - 60 * 60000), endedAt: new Date(todayStart - 30 * 60000) })
r = await call('GET', '/host/dash/lives?range=yesterday', T)
const perf = await call('GET', '/host/dash/performance?period=week', T)
check('rooms are excluded from live sessions on both screens', r.data.stats.sessions === 1 && perf.data.totals.lives === 1, { lives: r.data.stats.sessions, performance: perf.data.totals.lives })

await Live.deleteMany({ owner: host._id })
await Earning.deleteMany({ host: host._id })
await disconnectDb()
console.log(`\n${pass} passed, ${fails.length} failed`)
if (fails.length) console.log('Failed:\n - ' + fails.join('\n - '))
process.exit(fails.length ? 1 : 0)
