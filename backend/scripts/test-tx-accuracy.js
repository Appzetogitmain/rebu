// Transaction history: every rupee the host is shown must match the ledger.
// Builds a host with real multi-minute calls, live/chat gifts and messages,
// then checks each tab's rows, totals and paging against the Earning rows.
// Run via test-all.js.
import mongoose from 'mongoose'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { loadConfig, getConfig } from '../src/modules/config/config.service.js'
import { signUserToken } from '../src/core/auth.js'
import { User } from '../src/modules/users/user.model.js'
import { Earning, Withdrawal } from '../src/modules/earnings/earnings.models.js'
import { recordEarning, hostBalance } from '../src/modules/wallet/economy.service.js'

const API = process.env.API || 'http://127.0.0.1:4208'
let pass = 0
const fails = []
const check = (name, ok, detail) => {
  if (ok) { pass++; console.log(`  ✓ ${name}`) }
  else { fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 500)}` : ''}`) }
}
async function call(path, token) {
  const res = await fetch(API + '/api' + path, { headers: { authorization: `Bearer ${token}` } })
  return { status: res.status, data: await res.json().catch(() => null) }
}
const r2 = n => Math.round((n || 0) * 100) / 100
const exact = (a, b) => r2(a) === r2(b) // to the paisa, not "close enough"
const sum = (xs, f) => r2(xs.reduce((t, x) => t + (f ? f(x) : x), 0))

await connectDb()
await loadConfig()

// ---- a host, two paying users, and a ledger we control ----------------------
const host = await User.findOne({ 'host.approved': true })
const fan = async phone => (await User.findOne({ phone })) || (await User.create({ phone, name: `Fan ${phone.slice(-2)}`, coins: 0 }))
const fanA = await fan('9100000001')
const fanB = await fan('9100000002')
const id = host._id
const T = signUserToken(host)
await Earning.deleteMany({ host: id })
await Withdrawal.deleteMany({ host: id })

const oid = () => new mongoose.Types.ObjectId()
const callA = oid(), callB = oid(), callV = oid(), liveId = oid()
const made = []
const earn = async (o, when) => {
  const e = await recordEarning(id, o)
  if (when) { await Earning.updateOne({ _id: e._id }, { $set: { createdAt: when } }); e.createdAt = when }
  made.push(e)
  return e
}
const t0 = new Date('2026-12-01T10:00:00Z')
const min = n => new Date(t0.getTime() + n * 60000)

// Audio call 1: 7 minutes at 13 coins/min (odd rate → rounding pressure).
for (let n = 1; n <= 7; n++) await earn({ source: 'voice', coins: 13, from: fanA._id, fromName: 'Priya', minutes: 1, detail: `Minute ${n} × 13 coins`, ref: { kind: 'Call', id: callA } }, min(n))
// Audio call 2: 3 minutes, a different user.
for (let n = 1; n <= 3; n++) await earn({ source: 'voice', coins: 13, from: fanB._id, fromName: 'Neha', minutes: 1, ref: { kind: 'Call', id: callB } }, min(20 + n))
// Video call: 5 minutes at 29 coins/min.
for (let n = 1; n <= 5; n++) await earn({ source: 'video', coins: 29, from: fanA._id, fromName: 'Priya', minutes: 1, ref: { kind: 'Call', id: callV } }, min(40 + n))
// Gifts in a live, gifts elsewhere, messages, and a bonus.
const gl1 = await earn({ source: 'gift', coins: 199, from: fanA._id, fromName: 'Priya', detail: '🌹 Rose ×1 (live)', ref: { kind: 'Live', id: liveId } }, min(60))
const gl2 = await earn({ source: 'gift', coins: 50, from: fanB._id, fromName: 'Neha', detail: '🎈 Balloon (live)', ref: { kind: 'Live', id: liveId } }, min(61))
const gc1 = await earn({ source: 'gift', coins: 77, from: fanB._id, fromName: 'Neha', detail: '🧸 Teddy (call)', ref: { kind: 'Call', id: callA } }, min(62))
const gc2 = await earn({ source: 'gift', coins: 11, from: fanA._id, fromName: 'Priya', detail: '🍫 Choco (chat)', ref: { kind: 'Message', id: oid() } }, min(63))
const tk = await earn({ source: 'ticket', coins: 30, from: fanB._id, fromName: 'Neha', detail: 'Premium live entry', ref: { kind: 'Live', id: liveId } }, min(64))
const msgs = []
for (let i = 0; i < 4; i++) msgs.push(await earn({ source: 'chat', coins: 7, from: i % 2 ? fanB._id : fanA._id, fromName: i % 2 ? 'Neha' : 'Priya', detail: 'Chat message', ref: { kind: 'Message', id: oid() } }, min(70 + i)))
const bonus = await earn({ source: 'bonus', coins: 500, fromName: 'REBU', detail: 'Festival bonus' }, min(80))
const debit = await Earning.create({ host: id, source: 'bonus', coins: 0, gross: -40, commission: 0, agency: 0, net: -40, fromName: 'REBU', detail: 'Wrong payout reversed', createdAt: min(81) })
await Withdrawal.create({ host: id, amount: 100, fee: 5, net: 95, method: { kind: 'upi', label: 'UPI ••99' }, status: 'requested' })

const of = (...src) => made.filter(e => src.includes(e.source))
const code = u => `U${String(u).slice(-6).toUpperCase()}`

console.log('\ntransaction history — accuracy')

// ---- 1. the host's own arithmetic, from the config ---------------------------
{
  const { economy } = getConfig()
  const e = made[0]
  const gross = r2(13 * economy.coinInr)
  check('one charged minute: gross = coins × coin value, to the paisa', exact(e.gross, gross) && exact(e.commission, r2((gross * e.commissionPct) / 100)) && exact(e.net, r2(gross - e.commission - e.agency)), { coins: e.coins, coinInr: economy.coinInr, ...e.toObject?.() ?? e })
}

// ---- 2. Audio Call tab -------------------------------------------------------
let r = await call('/host/dash/transactions?filter=voice', T)
const voiceRows = r.data.items
const voiceLedger = of('voice')
{
  const a = voiceRows.find(x => x.minutes === 7)
  const b = voiceRows.find(x => x.minutes === 3)
  const ledgerA = voiceLedger.filter(e => String(e.ref.id) === String(callA))
  const ledgerB = voiceLedger.filter(e => String(e.ref.id) === String(callB))
  check('audio: 10 charged minutes collapse into 2 calls', r.data.total === 2 && voiceRows.length === 2, voiceRows.map(x => [x.minutes, x.amount]))
  check('audio: each call earns exactly the sum of its minutes', exact(a.amount, sum(ledgerA, e => e.net)) && exact(b.amount, sum(ledgerB, e => e.net)), [a.amount, sum(ledgerA, e => e.net), b.amount, sum(ledgerB, e => e.net)])
  check('audio: minutes are the real charged minutes', a.minutes === 7 && b.minutes === 3)
  check('audio: coins add up too', a.breakdown.coins === 7 * 13 && b.breakdown.coins === 3 * 13, [a.breakdown.coins, b.breakdown.coins])
  check('audio: the two calls are kept apart by who paid', a.userCode === code(fanA._id) && b.userCode === code(fanB._id), [a.userCode, b.userCode])
  check('audio: the breakdown adds up — value − commission − agency = earned', exact(a.breakdown.gross - a.breakdown.commission - a.breakdown.agency, a.amount) && exact(b.breakdown.gross - b.breakdown.commission - b.breakdown.agency, b.amount), [a.breakdown, b.breakdown])
  check('audio: the tab total is every audio rupee, nothing else', exact(r.data.totals.net, sum(voiceLedger, e => e.net)) && r.data.totals.minutes === 10 && r.data.totals.count === 2, [r.data.totals, sum(voiceLedger, e => e.net)])
  check('audio: newest call first', new Date(voiceRows[0].at) >= new Date(voiceRows[1].at), voiceRows.map(x => x.at))
}

// ---- 3. Video Call tab -------------------------------------------------------
r = await call('/host/dash/transactions?filter=video', T)
{
  const v = r.data.items[0]
  const ledger = of('video')
  check('video: one call, 5 minutes, and not a rupee of audio in it', r.data.total === 1 && v.minutes === 5 && exact(v.amount, sum(ledger, e => e.net)) && exact(r.data.totals.net, sum(ledger, e => e.net)), [v, r.data.totals])
  check('video: its commission rate is shown because every minute shares it', typeof v.breakdown.commissionPct === 'number' && v.breakdown.commissionPct === ledger[0].commissionPct, v.breakdown)
}

// ---- 4. Live Streaming Gifts vs Gifts ---------------------------------------
r = await call('/host/dash/transactions?filter=live_gift', T)
{
  const want = [gl1, gl2, tk]
  check('live gifts: only what was sent in a live, plus the paid entry', r.data.total === 3 && exact(sum(r.data.items, x => x.amount), sum(want, e => e.net)) && exact(r.data.totals.net, sum(want, e => e.net)), r.data.items.map(x => [x.title, x.amount]))
  check('live gifts: each row names the sender by code only', r.data.items.every(x => /^U[0-9A-F]{6}$/.test(x.userCode)) && !JSON.stringify(r.data.items).includes('Priya') && !JSON.stringify(r.data.items).includes('Neha'), r.data.items.map(x => [x.userCode, x.detail]))
  const rose = r.data.items.find(x => x.amount === r2(gl1.net))
  check('live gifts: a gift row earns exactly its ledger row', exact(rose.amount, gl1.net) && rose.breakdown.coins === 199, [rose.amount, gl1.net])
}
r = await call('/host/dash/transactions?filter=gift', T)
{
  const want = [gc1, gc2]
  check('gifts: only the ones outside a live', r.data.total === 2 && exact(sum(r.data.items, x => x.amount), sum(want, e => e.net)), r.data.items.map(x => [x.detail, x.amount]))
  check('gifts: the live gifts are not double-counted here', !r.data.items.some(x => exact(x.amount, gl1.net) || exact(x.amount, gl2.net)), r.data.items.map(x => x.amount))
}

// ---- 5. Message tab ----------------------------------------------------------
r = await call('/host/dash/transactions?filter=chat', T)
{
  check('messages: one row per paid message, with its own amount', r.data.total === 4 && r.data.items.length === 4 && r.data.items.every(x => exact(x.amount, msgs[0].net)), r.data.items.map(x => [x.userCode, x.amount]))
  check('messages: the total is what the 4 messages earned', exact(r.data.totals.net, sum(msgs, e => e.net)) && r.data.totals.count === 4, [r.data.totals, sum(msgs, e => e.net)])
  check('messages: both senders appear, as codes', new Set(r.data.items.map(x => x.userCode)).size === 2 && r.data.items.every(x => [code(fanA._id), code(fanB._id)].includes(x.userCode)), r.data.items.map(x => x.userCode))
  check('messages: every row carries its time', r.data.items.every(x => x.at && !Number.isNaN(new Date(x.at).getTime())), r.data.items.map(x => x.at))
}

// ---- 6. All ------------------------------------------------------------------
r = await call('/host/dash/transactions?filter=all&limit=100', T)
{
  const paid = made.filter(e => e.source !== 'bonus')
  check('all: every paid earning, one row each (calls not grouped here)', r.data.total === paid.length, [r.data.total, paid.length])
  check('all: the sum of the rows is the sum of the ledger', exact(sum(r.data.items, x => x.amount), sum(paid, e => e.net)) && exact(r.data.totals.net, sum(paid, e => e.net)), [sum(r.data.items, x => x.amount), sum(paid, e => e.net)])
  check('all: the bonus and the deduction are not here', !r.data.items.some(x => x.type === 'bonus') && !r.data.items.some(x => x.amount < 0), r.data.items.filter(x => x.amount < 0 || x.type === 'bonus'))
  check('all: no withdrawal is here', !r.data.items.some(x => x.type === 'withdrawal'), r.data.items.map(x => x.type))
  check('all: no paying user is named anywhere', !/Priya|Neha/.test(JSON.stringify(r.data)), r.data.items.map(x => x.detail))
  check('all: rows come newest first', r.data.items.every((x, i) => i === 0 || new Date(r.data.items[i - 1].at) >= new Date(x.at)))
}

// ---- 7. Paging doesn't lose or repeat money ---------------------------------
{
  const p1 = await call('/host/dash/transactions?filter=all&page=1&limit=5', T)
  const all = [...p1.data.items]
  for (let page = 2; page <= p1.data.pages; page++) all.push(...(await call(`/host/dash/transactions?filter=all&page=${page}&limit=5`, T)).data.items)
  const ids = new Set(all.map(x => x.id))
  const paid = made.filter(e => e.source !== 'bonus')
  check('paging: every page together holds each row once, and the same money', ids.size === all.length && all.length === paid.length && exact(sum(all, x => x.amount), sum(paid, e => e.net)), [all.length, paid.length, ids.size])
  const last = await call(`/host/dash/transactions?filter=all&page=${p1.data.pages}&limit=5`, T)
  check('paging: the total is the same on every page', p1.data.total === last.data.total && exact(p1.data.totals.net, last.data.totals.net), [p1.data.total, last.data.total])
  const past = await call(`/host/dash/transactions?filter=all&page=${p1.data.pages + 3}&limit=5`, T)
  check('paging: past the last page is empty, not a repeat of the first', past.data.items.length === 0, past.data.items)
  const v1 = await call('/host/dash/transactions?filter=voice&page=1&limit=1', T)
  const v2 = await call('/host/dash/transactions?filter=voice&page=2&limit=1', T)
  check('paging: grouped calls page correctly, one call per page', v1.data.items.length === 1 && v2.data.items.length === 1 && v1.data.items[0].id !== v2.data.items[0].id && v1.data.total === 2, [v1.data.items[0]?.minutes, v2.data.items[0]?.minutes])
}

// ---- 8. The tabs together = the host's earnings ------------------------------
{
  const tabs = ['voice', 'video', 'live_gift', 'gift', 'chat']
  const totals = []
  for (const t of tabs) totals.push((await call(`/host/dash/transactions?filter=${t}`, T)).data.totals.net)
  const paid = made.filter(e => e.source !== 'bonus')
  check('the five tabs add up to every paid rupee, with nothing counted twice', exact(sum(totals), sum(paid, e => e.net)), [totals, sum(totals), sum(paid, e => e.net)])
  const counts = []
  for (const t of tabs) counts.push((await call(`/host/dash/transactions?filter=${t}`, T)).data.total)
  check('every paid earning belongs to exactly one tab', counts.reduce((a, b) => a + b, 0) === 2 + 1 + 3 + 2 + 4, counts)
}

// ---- 9. Bonuses and adjustments, on the Withdrawals screen -------------------
r = await call('/host/withdrawals?kind=adjustments', T)
{
  const items = r.data.items
  check('withdrawals screen: the bonus and the deduction are both here', r.data.total === 2 && items.some(x => exact(x.amount, bonus.net) && /Bonus/.test(x.title)) && items.some(x => exact(x.amount, -40) && /Deducted/.test(x.title)), items.map(x => [x.title, x.amount]))
  check('withdrawals screen: a bonus keeps all of it — no commission', exact(bonus.net, bonus.gross) && bonus.commission === 0, { net: bonus.net, gross: bonus.gross, commission: bonus.commission })
  check('withdrawals screen: the withdrawal list itself is untouched', (await call('/host/withdrawals', T)).data.items.every(x => x.kind !== 'adjustment'))
}

// ---- 10. Against the wallet the host actually sees ---------------------------
{
  const w = (await call('/host/dash/wallet', T)).data
  const bal = await hostBalance(id)
  const paid = made.filter(e => e.source !== 'bonus')
  const adj = (await call('/host/withdrawals?kind=adjustments', T)).data.items
  const shown = r2(sum(paid, e => e.net) + sum(adj, x => x.amount))
  check('the history plus the adjustments equal the host’s lifetime earnings', exact(shown, bal.lifetime) && exact(w.balance.lifetime, bal.lifetime), { shown, lifetime: bal.lifetime })
  check('wallet: available = earned − on hold − withdrawn, unchanged by any of this', exact(bal.available, Math.max(0, r2(bal.lifetime - bal.onHold - bal.withdrawn))) && exact(w.balance.pendingPayout, 100), w.balance)
}

// ---- 11. A bad filter is refused --------------------------------------------
{
  const bad = await call('/host/dash/transactions?filter=withdrawal', T)
  check('an old or unknown filter is refused, not silently treated as All', bad.status === 400, bad.status)
}

console.log(`\n${pass} passed, ${fails.length} failed`)
if (fails.length) console.log(fails.map(f => `  - ${f}`).join('\n'))
await disconnectDb()
process.exit(fails.length ? 1 : 0)
