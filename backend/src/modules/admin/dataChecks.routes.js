// Admin → Data checks. The client's 10 data rules (2026-12-18), each with a live check
// against the database, the records that break it, and a fix where one is safe:
//   1 each Host ID's data separate      6 complaints for failed payments / wrong credits
//   2 call time + earnings on server    7 clear earnings account for the host
//   3 no double credit for one call     8 history kept after app close / logout
//   4 right status on disconnect        9 usable on mobile screens
//   5 every wallet change recorded     10 final approval only after testing (sign-off list)
import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { ah, parse } from '../../core/http.js'
import { badRequest, conflict, notFound } from '../../core/errors.js'
import { requireAdmin } from '../../core/auth.js'
import { Admin } from '../admins/admin.model.js'
import { audit } from '../audit/audit.model.js'
import { User } from '../users/user.model.js'
import { Call } from '../calls/call.model.js'
import { Live } from '../lives/live.model.js'
import { CoinTxn, Payment } from '../wallet/wallet.models.js'
import { Dispute, Earning, Withdrawal } from '../earnings/earnings.models.js'
import { PayoutMethod } from '../hosts/hosts.models.js'
import { SupportTicket } from '../reports/reports.models.js'
import { getConfig } from '../config/config.service.js'
import { endCall } from '../calls/calls.service.js'
import { endLiveByAdmin } from '../lives/lives.service.js'

const { Schema } = mongoose
const DAY = 864e5
const MAX_ITEMS = 50
const BILLING_MS = Number(process.env.CALL_BILLING_MS) || 60_000
const r2 = n => Math.round((n || 0) * 100) / 100
const sid = id => String(id)
const hostIdOf = id => sid(id).slice(-6).toUpperCase()
const ACTIVE = ['ringing', 'connected']

// ---- Feature sign-off list (rule 10) -------------------------------------------------------------
const featureSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    status: { type: String, enum: ['testing', 'approved', 'changes'], default: 'testing' },
    note: { type: String, default: '' },
    by: String,
    at: Date,
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
)
export const FeatureApproval = mongoose.models.FeatureApproval || mongoose.model('FeatureApproval', featureSchema)

const DEFAULT_FEATURES = [
  ['host_dashboard', 'Host app: Host Dashboard (20 sections)'],
  ['call_types', 'Host app: Available for audio / video call buttons'],
  ['live_effects', 'Live: beauty filters and face stickers'],
  ['agency_commission', 'Agencies: commission, company share and breakdowns'],
  ['registration_links', 'WhatsApp host registration links'],
  ['sub_admins', 'Admin: sub-admins and roles'],
  ['host_controls', 'Admin: audio / video / live switches, own commission, warnings'],
  ['profile_edits', 'Admin: profile edit approval'],
  ['host_performance', 'Admin: host performance and ranking'],
  ['payment_complaints', 'Payment complaints from Transaction history'],
  ['data_checks', 'Admin: data checks'],
]
async function features() {
  if (!(await FeatureApproval.estimatedDocumentCount())) {
    await FeatureApproval.insertMany(
      DEFAULT_FEATURES.map(([key, title], i) => ({ key, title, order: i })),
      { ordered: false },
    ).catch(() => {}) // another request seeded them first
  }
  return FeatureApproval.find().sort({ order: 1, createdAt: 1 }).lean()
}
const featureOut = f => ({ id: sid(f._id), key: f.key, title: f.title, status: f.status, note: f.note || '', by: f.by || null, at: f.at || null })

// ---- helpers --------------------------------------------------------------------------------------
async function names(ids) {
  const uniq = [...new Set(ids.filter(Boolean).map(sid))]
  const rows = await User.find({ _id: { $in: uniq } }, { name: 1, phone: 1, 'host.displayName': 1, 'host.approved': 1 }).lean()
  return new Map(rows.map(u => [sid(u._id), { name: u.host?.approved ? u.host.displayName || u.name : u.name, phone: u.phone, host: !!u.host?.approved }]))
}
const personLink = (id, who) => (who?.host ? `/admin/hosts/${id}` : `/admin/users/${id}`)
const maskUpi = v => {
  const [a, b] = String(v).split('@')
  return `${a.slice(0, 3)}…${b ? `@${b}` : ''}`
}
const status = (bad, info) => (bad ? 'attention' : info ? 'info' : 'ok')

// ---- the checks ------------------------------------------------------------------------------------
async function runChecks(days) {
  const since = new Date(Date.now() - days * DAY)
  const cfg = getConfig().settings
  const ringMs = (Number(process.env.CALL_RING_SECS) || cfg.limits?.ringTimeoutSecs || 30) * 1000
  const maxCalls = cfg.limits?.maxCallsAtOnce || 1

  // Calls in the period with paid minutes, and their money rows.
  const calls = await Call.find({ status: 'ended', minutes: { $gt: 0 }, endedAt: { $gte: since } }, { caller: 1, host: 1, type: 1, rate: 1, minutes: 1, chargedCoins: 1, duration: 1, endedAt: 1, refunded: 1 }).lean()
  const callIds = calls.map(c => c._id)
  const [earnRows, txnRows, refundRows] = await Promise.all([
    Earning.aggregate([
      { $match: { 'ref.id': { $in: callIds }, source: { $in: ['video', 'voice'] } } },
      { $group: { _id: '$ref.id', n: { $sum: 1 }, coins: { $sum: '$coins' } } },
    ]),
    CoinTxn.aggregate([
      { $match: { 'ref.id': { $in: callIds }, type: 'call' } },
      { $group: { _id: '$ref.id', n: { $sum: 1 }, coins: { $sum: '$coins' } } },
    ]),
    CoinTxn.aggregate([
      { $match: { 'ref.id': { $in: callIds }, type: 'refund' } },
      { $group: { _id: '$ref.id', n: { $sum: 1 } } },
    ]),
  ])
  const earnBy = new Map(earnRows.map(x => [sid(x._id), x]))
  const txnBy = new Map(txnRows.map(x => [sid(x._id), x]))
  const refundBy = new Map(refundRows.map(x => [sid(x._id), x.n]))
  const people = await names(calls.flatMap(c => [c.caller, c.host]))
  const callItem = (c, problem) => ({
    id: sid(c._id),
    title: `${c.type === 'video' ? 'Video' : 'Audio'} call · ${people.get(sid(c.caller))?.name || 'User'} → ${people.get(sid(c.host))?.name || 'Host'}`,
    sub: problem,
    at: c.endedAt,
    to: `/admin/calls?q=${sid(c._id)}`,
  })

  const wrong = []
  const doubled = []
  const minuteSecs = BILLING_MS / 1000
  for (const c of calls) {
    const e = earnBy.get(sid(c._id)) || { n: 0, coins: 0 }
    const t = txnBy.get(sid(c._id)) || { n: 0, coins: 0 }
    if (e.n > c.minutes || t.n > c.minutes) doubled.push(callItem(c, `${c.minutes} paid min, but the host was credited ${e.n}× and the user charged ${t.n}×`))
    else if (c.chargedCoins !== c.minutes * c.rate || e.n !== c.minutes || t.n !== c.minutes || e.coins !== c.chargedCoins || -t.coins !== c.chargedCoins)
      wrong.push(callItem(c, `${c.minutes} min × ${c.rate} = ${c.minutes * c.rate} coins; call says ${c.chargedCoins}, user paid ${-t.coins} (${t.n} rows), host credited ${e.coins} (${e.n} rows)`))
    else if (c.minutes > Math.ceil((c.duration || 0) / minuteSecs) + 1) wrong.push(callItem(c, `${c.minutes} min charged for a ${c.duration}s call`))
    if ((refundBy.get(sid(c._id)) || 0) > 1) doubled.push(callItem(c, `refunded ${refundBy.get(sid(c._id))} times`))
  }

  // Rule 1: one person behind several Host IDs (same payout account).
  const pm = await PayoutMethod.find({}, { host: 1, kind: 1, upi: 1, account: 1, ifsc: 1 }).lean()
  const groups = new Map()
  for (const m of pm) {
    const k = m.kind === 'upi' && m.upi ? `upi:${m.upi.trim().toLowerCase()}` : m.account ? `bank:${String(m.account).trim()}:${String(m.ifsc || '').trim().toUpperCase()}` : null
    if (!k) continue
    const g = groups.get(k) || { m, hosts: new Set() }
    g.hosts.add(sid(m.host))
    groups.set(k, g)
  }
  const shared = [...groups.values()].filter(g => g.hosts.size > 1)
  const sharedPeople = await names(shared.flatMap(g => [...g.hosts]))
  const sharedItems = shared.map(g => {
    const hs = [...g.hosts]
    return {
      id: hs.join('-'),
      title: g.m.kind === 'upi' ? `UPI ${maskUpi(g.m.upi)} used by ${hs.length} Host IDs` : `Bank account ••${String(g.m.account).slice(-4)} used by ${hs.length} Host IDs`,
      sub: hs.map(h => `${sharedPeople.get(h)?.name || 'Host'} (ID ${hostIdOf(h)})`).join(', '),
      to: `/admin/hosts/${hs[0]}`,
    }
  })

  // Rule 4: things still marked active that shouldn't be.
  const now = Date.now()
  const [stuckConnected, stuckRinging, stuckLives, busyHosts, dropCalls, dropLives] = await Promise.all([
    Call.find({ status: 'connected', updatedAt: { $lt: new Date(now - BILLING_MS * 3) } }, { caller: 1, host: 1, type: 1, connectedAt: 1, minutes: 1 }).limit(MAX_ITEMS).lean(),
    Call.find({ status: 'ringing', createdAt: { $lt: new Date(now - ringMs - 60_000) } }, { caller: 1, host: 1, type: 1, createdAt: 1 }).limit(MAX_ITEMS).lean(),
    Live.find({ status: 'live', ownerSeenAt: { $lt: new Date(now - 3 * 60_000) } }, { owner: 1, title: 1, startedAt: 1, ownerSeenAt: 1 }).limit(MAX_ITEMS).lean(),
    User.find({ 'host.approved': true, $or: [{ 'host.busy': true }, { 'host.calls': { $gt: 0 } }] }, { name: 1, host: 1 }).lean(),
    Call.countDocuments({ endReason: 'disconnect', endedAt: { $gte: since } }),
    Live.countDocuments({ endReason: { $in: ['host_disconnected', 'stale'] }, endedAt: { $gte: since } }),
  ])
  const activeByHost = new Map(
    (await Call.aggregate([{ $match: { host: { $in: busyHosts.map(h => h._id) }, status: { $in: ACTIVE } } }, { $group: { _id: '$host', n: { $sum: 1 } } }])).map(x => [sid(x._id), x.n]),
  )
  const stuckBusy = busyHosts.filter(h => {
    const n = activeByHost.get(sid(h._id)) || 0
    return (h.host.calls || 0) !== n || !!h.host.busy !== n >= maxCalls
  })
  const livePeople = await names([...stuckConnected, ...stuckRinging].flatMap(c => [c.caller, c.host]).concat(stuckLives.map(l => l.owner)))
  const mins = d => Math.round((now - new Date(d)) / 60000)
  const disconnectItems = [
    ...stuckConnected.map(c => ({
      id: sid(c._id),
      title: `Call still “connected” · ${livePeople.get(sid(c.caller))?.name || 'User'} → ${livePeople.get(sid(c.host))?.name || 'Host'}`,
      sub: `no billing for ${mins(c.updatedAt || c.connectedAt)} min · ${c.minutes} min paid`,
      to: `/admin/calls?q=${sid(c._id)}`,
      fix: { kind: 'call', id: sid(c._id), label: 'End call' },
    })),
    ...stuckRinging.map(c => ({
      id: sid(c._id),
      title: `Call still ringing · ${livePeople.get(sid(c.caller))?.name || 'User'} → ${livePeople.get(sid(c.host))?.name || 'Host'}`,
      sub: `ringing for ${mins(c.createdAt)} min`,
      to: `/admin/calls?q=${sid(c._id)}`,
      fix: { kind: 'call', id: sid(c._id), label: 'End call' },
    })),
    ...stuckLives.map(l => ({
      id: sid(l._id),
      title: `Live still on · ${livePeople.get(sid(l.owner))?.name || 'Host'}`,
      sub: `host not seen for ${mins(l.ownerSeenAt)} min${l.title ? ` · ${l.title}` : ''}`,
      to: '/admin/lives',
      fix: { kind: 'live', id: sid(l._id), label: 'End live' },
    })),
    ...stuckBusy.map(h => ({
      id: sid(h._id),
      title: `${h.host.displayName || h.name} shows as busy`,
      sub: `marked ${h.host.calls || 0} call(s) in progress, really ${activeByHost.get(sid(h._id)) || 0} — users can’t reach her`,
      to: `/admin/hosts/${h._id}`,
      fix: { kind: 'busy', id: sid(h._id), label: 'Free her' },
    })),
  ]

  // Rule 5: wallet balances match their history.
  const [lastTxn, chainTxns] = await Promise.all([
    CoinTxn.aggregate([{ $sort: { user: 1, _id: -1 } }, { $group: { _id: '$user', balance: { $first: '$balance' }, n: { $sum: 1 } } }]),
    CoinTxn.find({ createdAt: { $gte: since } }, { user: 1, coins: 1, balance: 1, title: 1, type: 1, createdAt: 1 }).sort({ user: 1, _id: 1 }).lean(),
  ])
  const lastBy = new Map(lastTxn.map(x => [sid(x._id), x]))
  const coinUsers = await User.find({ $or: [{ coins: { $gt: 0 } }, { _id: { $in: lastTxn.map(x => x._id) } }] }, { name: 1, phone: 1, coins: 1, host: 1 }).lean()
  const ledgerItems = []
  for (const u of coinUsers) {
    const last = lastBy.get(sid(u._id))
    const expected = last ? last.balance : 0
    if ((u.coins || 0) !== expected)
      ledgerItems.push({
        id: sid(u._id),
        title: `${u.name || u.phone} · balance ${u.coins || 0} coins`,
        sub: last ? `history ends at ${expected} coins (${last.n} entries)` : 'has coins but no coin history',
        to: `/admin/users/${u._id}`,
      })
  }
  const chainPeople = new Map()
  for (let i = 1; i < chainTxns.length; i++) {
    const a = chainTxns[i - 1]
    const b = chainTxns[i]
    if (sid(a.user) !== sid(b.user)) continue
    if (a.balance + b.coins !== b.balance && !chainPeople.has(sid(b.user))) chainPeople.set(sid(b.user), { a, b })
  }
  const chainNames = await names([...chainPeople.keys()])
  for (const [uid, { a, b }] of chainPeople)
    ledgerItems.push({
      id: `chain-${uid}`,
      title: `${chainNames.get(uid)?.name || 'User'} · history doesn’t add up`,
      sub: `${a.balance} ${b.coins >= 0 ? '+' : '−'} ${Math.abs(b.coins)} should be ${a.balance + b.coins}, entry says ${b.balance} (“${b.title || b.type}”)`,
      at: b.createdAt,
      to: `/admin/users/${uid}`,
    })
  // Hosts paid out more than they earned.
  const [earnAll, wdAll] = await Promise.all([
    Earning.aggregate([{ $match: { status: { $ne: 'reversed' } } }, { $group: { _id: '$host', net: { $sum: '$net' } } }]),
    Withdrawal.aggregate([{ $match: { status: { $ne: 'rejected' } } }, { $group: { _id: '$host', amount: { $sum: '$amount' } } }]),
  ])
  const earnedBy = new Map(earnAll.map(x => [sid(x._id), x.net]))
  const over = wdAll.filter(w => w.amount - (earnedBy.get(sid(w._id)) || 0) > 0.01)
  const overNames = await names(over.map(w => w._id))
  for (const w of over)
    ledgerItems.push({
      id: `over-${w._id}`,
      title: `${overNames.get(sid(w._id))?.name || 'Host'} · paid out more than earned`,
      sub: `withdrawn ₹${r2(w.amount)}, earned ₹${r2(earnedBy.get(sid(w._id)))}`,
      to: `/admin/hosts/${w._id}`,
    })

  // Rule 6: complaints and money problems waiting.
  const [tickets, disputes, failedPays, waitingPays, slowPayouts] = await Promise.all([
    SupportTicket.find({ status: { $ne: 'closed' }, $or: [{ 'ref.id': { $exists: true } }, { category: /payment|refund|withdraw|coin|earning/i }] }, { fromName: 1, subject: 1, category: 1, ref: 1, createdAt: 1, status: 1 }).sort({ createdAt: 1 }).limit(MAX_ITEMS).lean(),
    Dispute.find({ status: 'open' }, { host: 1, reason: 1, createdAt: 1 }).sort({ createdAt: 1 }).limit(MAX_ITEMS).lean(),
    Payment.countDocuments({ status: 'failed', createdAt: { $gte: since } }),
    Payment.find({ status: 'created', method: { $exists: true, $ne: null }, createdAt: { $lt: new Date(now - 30 * 60_000), $gte: since } }, { user: 1, amount: 1, coins: 1, createdAt: 1 }).limit(MAX_ITEMS).lean(),
    // Late by the time the admin promised (3 days when none was given), or reported as not received.
    Withdrawal.find(
      {
        $or: [
          { status: { $in: ['requested', 'processing'] }, 'eta.by': { $exists: false }, createdAt: { $lt: new Date(now - 3 * DAY) } },
          { status: 'processing', 'eta.by': { $lt: new Date(now) } },
          { status: { $in: ['processing', 'paid'] }, 'receipt.status': 'not_received' },
        ],
      },
      { host: 1, amount: 1, status: 1, createdAt: 1, receipt: 1, eta: 1 },
    ).limit(MAX_ITEMS).lean(),
  ])
  const cPeople = await names([...disputes.map(d => d.host), ...waitingPays.map(p => p.user), ...slowPayouts.map(w => w.host)])
  const age = d => {
    const h = (now - new Date(d)) / 3600000
    return h < 24 ? `${Math.max(1, Math.round(h))} h` : `${Math.round(h / 24)} d`
  }
  const complaintItems = [
    ...tickets.map(t => ({ id: sid(t._id), title: `Support: ${t.subject}`, sub: `${t.fromName || 'User'} · ${t.category}${t.ref?.label ? ` · ${t.ref.label}` : ''} · waiting ${age(t.createdAt)}`, at: t.createdAt, to: '/admin/support', old: now - new Date(t.createdAt) > 2 * DAY })),
    ...disputes.map(d => ({ id: sid(d._id), title: `Earning dispute · ${cPeople.get(sid(d.host))?.name || 'Host'}`, sub: `${d.reason} · waiting ${age(d.createdAt)}`, at: d.createdAt, to: '/admin/finance/disputes', old: now - new Date(d.createdAt) > 2 * DAY })),
    ...waitingPays.map(p => ({ id: sid(p._id), title: `Recharge not confirmed · ${cPeople.get(sid(p.user))?.name || 'User'}`, sub: `₹${p.amount} for ${p.coins} coins · started ${age(p.createdAt)} ago, still waiting for the gateway`, at: p.createdAt, to: `/admin/finance/transactions?q=${sid(p._id)}`, old: now - new Date(p.createdAt) > DAY })),
    ...slowPayouts.map(w => ({ id: sid(w._id), title: `${w.receipt?.status === 'not_received' ? 'Payout not received' : 'Payout waiting'} · ${cPeople.get(sid(w.host))?.name || 'Host'}`, sub: `₹${w.amount} · ${w.status}${w.eta?.text ? ` · promised in ${w.eta.text}` : ''} · requested ${age(w.createdAt)} ago`, at: w.createdAt, to: '/admin/finance/withdrawals', old: true })),
  ]

  // Rule 7: each earning row adds up.
  const badMath = await Earning.find({
    createdAt: { $gte: since },
    $expr: { $or: [{ $gt: [{ $abs: { $subtract: [{ $subtract: [{ $subtract: ['$gross', '$commission'] }, { $ifNull: ['$agency', 0] }] }, '$net'] } }, 0.011] }, { $lt: ['$net', 0] }] },
  }).limit(MAX_ITEMS).lean()
  const oldHolds = await Earning.find({ status: 'review', createdAt: { $lt: new Date(now - 7 * DAY) } }, { host: 1, net: 1, source: 1, createdAt: 1 }).limit(MAX_ITEMS).lean()
  const ePeople = await names([...badMath, ...oldHolds].map(e => e.host))
  const statementItems = [
    ...badMath.map(e => ({ id: sid(e._id), title: `${ePeople.get(sid(e.host))?.name || 'Host'} · earning doesn’t add up`, sub: `₹${e.gross} − ₹${e.commission} commission − ₹${e.agency || 0} agency ≠ ₹${e.net} net (${e.source})`, at: e.createdAt, to: `/admin/hosts/${e.host}` })),
    ...oldHolds.map(e => ({ id: sid(e._id), title: `${ePeople.get(sid(e.host))?.name || 'Host'} · ₹${e.net} on hold for ${age(e.createdAt)}`, sub: `${e.source} earning under review`, at: e.createdAt, to: '/admin/finance/disputes' })),
  ]
  const earnCount = await Earning.countDocuments({ createdAt: { $gte: since } })

  // Rule 8: what's kept.
  const [nCalls, nTxns, nEarn, nWd, nPays] = await Promise.all([
    Call.estimatedDocumentCount(),
    CoinTxn.estimatedDocumentCount(),
    Earning.estimatedDocumentCount(),
    Withdrawal.estimatedDocumentCount(),
    Payment.estimatedDocumentCount(),
  ])

  // Rule 10: sign-off list.
  const fl = (await features()).map(featureOut)
  const approved = fl.filter(f => f.status === 'approved').length
  const changes = fl.filter(f => f.status === 'changes').length

  const cap = list => list.slice(0, MAX_ITEMS)
  const disputeOld = complaintItems.filter(i => i.old).length
  return [
    {
      key: 'separate',
      n: 1,
      hi: 'हर Host ID का डेटा दूसरे होस्ट से पूरी तरह अलग और सुरक्षित होना चाहिए।',
      title: 'Each Host ID’s data is separate and secure',
      how: 'Each host signs in with her own phone number and OTP, one number = one account. Every host screen in the app reads only her own calls, earnings and payouts (enforced by the server and covered by tests). Admins see only the pages their role allows. This check looks for Host IDs paid to the same UPI or bank account, which can mean one person runs several IDs.',
      status: status(sharedItems.length),
      summary: sharedItems.length ? `${sharedItems.length} payout account(s) shared between Host IDs` : `${pm.length} payout accounts, none shared between Host IDs`,
      items: cap(sharedItems),
      count: sharedItems.length,
    },
    {
      key: 'server_record',
      n: 2,
      hi: 'कॉल की अवधि और कमाई सर्वर पर रिकॉर्ड होनी चाहिए।',
      title: 'Call time and earnings are recorded on the server',
      how: 'The server starts the clock when the host answers and charges every minute itself; the phone never sends the time or the amount. Each paid minute writes one charge to the user and one earning to the host. This check compares every finished call with those rows.',
      status: status(wrong.length),
      summary: `${calls.length - wrong.length - doubled.length} of ${calls.length} paid calls in the last ${days} days match exactly`,
      items: cap(wrong),
      count: wrong.length,
    },
    {
      key: 'no_double',
      n: 3,
      hi: 'एक ही कॉल की कमाई दो बार क्रेडिट नहीं होनी चाहिए।',
      title: 'One call is never credited twice',
      how: 'A minute is marked paid and its coins moved in one database transaction, and only if that minute isn’t paid yet. So a repeated request, both people hanging up together, or a server restart can’t pay it again. A call can be refunded only once.',
      status: status(doubled.length),
      summary: doubled.length ? `${doubled.length} call(s) credited or refunded more than once` : `No double credits or refunds in ${calls.length} paid calls`,
      items: cap(doubled),
      count: doubled.length,
    },
    {
      key: 'disconnect',
      n: 4,
      hi: 'इंटरनेट डिस्कनेक्ट होने पर कॉल और लाइव सेशन का सही स्टेटस रिकॉर्ड हो।',
      title: 'Calls and lives get the right status when the internet drops',
      how: `If a phone loses internet, the call waits ${Math.round((Number(process.env.CALL_DISCONNECT_GRACE_MS) || 30000) / 1000)} seconds for it to come back, then ends as “disconnected” and billing stops. A live ends when its host has been gone for 1 minute. After a server restart, calls left open are closed with only paid time counted. This check lists anything still marked active that shouldn’t be.`,
      status: status(disconnectItems.length),
      summary: disconnectItems.length
        ? `${disconnectItems.length} stuck call(s), live(s) or busy host(s)`
        : `Nothing stuck · ${dropCalls} call(s) and ${dropLives} live(s) ended by a dropped connection in ${days} days`,
      items: cap(disconnectItems),
      count: disconnectItems.length,
    },
    {
      key: 'ledger',
      n: 5,
      hi: 'वॉलेट और ट्रांजैक्शन में सभी बदलावों का रिकॉर्ड रहे।',
      title: 'Every wallet change is recorded',
      how: 'Every coin change writes a history entry with the balance after it. Host balances aren’t stored at all: they are worked out from her earnings and payouts each time, so they can’t drift. Admin changes also go to the Audit log. This check compares each wallet with its history.',
      status: status(ledgerItems.length),
      summary: ledgerItems.length ? `${ledgerItems.length} wallet(s) don’t match their history` : `${coinUsers.length} wallets match their history · no host paid out more than earned`,
      items: cap(ledgerItems),
      count: ledgerItems.length,
    },
    {
      key: 'complaints',
      n: 6,
      hi: 'असफल पेमेंट या गलत क्रेडिट होने पर शिकायत और जांच की सुविधा हो।',
      title: 'Complaints and checks for failed payments or wrong credits',
      how: 'Users report any recharge, call or coin entry from Transaction history; hosts report any earning or payout. The report reaches Support tickets or Earning disputes as high priority with the record attached. Admins can refund a call, adjust coins or earnings, and every action is audited.',
      status: status(disputeOld, complaintItems.length || failedPays),
      summary: complaintItems.length
        ? `${complaintItems.length} open · ${disputeOld} waiting too long · ${failedPays} failed recharge(s) in ${days} days`
        : `No open money complaints · ${failedPays} failed recharge(s) in ${days} days`,
      items: cap(complaintItems.map(({ old, ...i }) => ({ ...i, late: old }))),
      count: complaintItems.length,
    },
    {
      key: 'host_statement',
      n: 7,
      hi: 'होस्ट को अपनी कमाई का सही और स्पष्ट हिसाब मिले।',
      title: 'Hosts get a correct, clear account of their earnings',
      how: 'Each earning keeps its coins, REBU commission, agency cut and her net amount at the rate in force at that moment. She sees the same rows in her app (Wallet, Transactions, Income); admins see them on her page under Statement. This check confirms every row adds up and nothing sits on hold too long.',
      status: status(statementItems.length),
      summary: statementItems.length ? `${statementItems.length} earning(s) need a look` : `${earnCount} earnings in ${days} days all add up`,
      items: cap(statementItems),
      count: statementItems.length,
    },
    {
      key: 'history',
      n: 8,
      hi: 'ऐप बंद होने या लॉगआउट होने पर भी पुरानी हिस्ट्री सुरक्षित रहे।',
      title: 'History stays safe after closing the app or logging out',
      how: 'All history lives on the server, not on the phone. Closing the app, logging out or reinstalling only removes the login from that phone; signing in again shows everything.',
      status: 'ok',
      summary: `Kept on the server: ${nCalls} calls, ${nTxns} coin entries, ${nEarn} earnings, ${nWd} payouts, ${nPays} recharges`,
      items: [],
      count: 0,
    },
    {
      key: 'mobile',
      n: 9,
      hi: 'सभी सेक्शन मोबाइल स्क्रीन पर आसानी से इस्तेमाल किए जा सकें।',
      title: 'Every section works on a mobile screen',
      how: 'The app is made for phones. Admin pages are checked at phone width (390 px): the menu folds away, cards stack, and wide tables scroll inside their card so the page never scrolls sideways. Checked by hand; there is nothing to measure here.',
      status: 'info',
      manual: true,
      summary: 'Checked by hand at phone width',
      items: [],
      count: 0,
    },
    {
      key: 'approval',
      n: 10,
      hi: 'हर फीचर का टेस्टिंग के बाद ही फाइनल अप्रूवल दिया जाए।',
      title: 'Final approval for each feature only after testing',
      how: 'Each feature stays “In testing” until someone tries it and marks it Approved, or asks for changes with a note. Who approved it and when is recorded.',
      status: status(changes, approved < fl.length),
      summary: `${approved} of ${fl.length} features approved${changes ? ` · ${changes} need changes` : ''}`,
      items: [],
      features: fl,
      count: fl.length - approved,
    },
  ]
}

export const dataChecksAdmin = Router()
dataChecksAdmin.use(requireAdmin(Admin, 'data_checks'))

dataChecksAdmin.get(
  '/',
  ah(async (req, res) => {
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30
    const checks = await runChecks(days)
    res.json({ ranAt: new Date(), days, attention: checks.filter(c => c.status === 'attention').length, checks })
  }),
)

// Safe fixes for rule 4.
dataChecksAdmin.post(
  '/fix',
  ah(async (req, res) => {
    const { kind, id } = parse(z.object({ kind: z.enum(['call', 'live', 'busy']), id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') }), req.body)
    if (kind === 'call') {
      const c = await Call.findById(id, { status: 1 }).lean()
      if (!c) throw notFound('Call')
      if (!ACTIVE.includes(c.status)) throw conflict('This call has already ended.')
      await endCall(id, { reason: 'admin' })
      await audit(req, 'Ended a stuck call (Data checks)', id)
    } else if (kind === 'live') {
      await endLiveByAdmin(id, 'Ended by REBU: the host’s connection was lost', req.admin.name)
      await audit(req, 'Ended a stuck live (Data checks)', id)
    } else {
      const u = await User.findOne({ _id: id, 'host.approved': true }, { host: 1 })
      if (!u) throw notFound('Host')
      const n = await Call.countDocuments({ host: u._id, status: { $in: ACTIVE } })
      const max = getConfig().settings.limits?.maxCallsAtOnce || 1
      await User.updateOne({ _id: u._id }, { $set: { 'host.calls': n, 'host.busy': n >= max } })
      await audit(req, `Freed a host stuck as busy (Data checks): ${u.host.calls || 0} → ${n} calls`, id)
    }
    res.json({ ok: true })
  }),
)

// Rule 10: feature sign-off.
dataChecksAdmin.get('/features', ah(async (req, res) => res.json({ items: (await features()).map(featureOut) })))
dataChecksAdmin.post(
  '/features',
  ah(async (req, res) => {
    const { title } = parse(z.object({ title: z.string().trim().min(3).max(120) }), req.body)
    const key = `custom_${Date.now().toString(36)}`
    const last = await FeatureApproval.findOne().sort({ order: -1 }).lean()
    const f = await FeatureApproval.create({ key, title, order: (last?.order ?? 0) + 1 })
    await audit(req, `Added feature to sign-off list: ${title}`, f._id)
    res.status(201).json({ feature: featureOut(f.toObject()) })
  }),
)
dataChecksAdmin.patch(
  '/features/:id',
  ah(async (req, res) => {
    const d = parse(z.object({ status: z.enum(['testing', 'approved', 'changes']), note: z.string().trim().max(500).optional() }), req.body)
    if (d.status === 'changes' && !d.note) throw badRequest('Say what needs to change.')
    if (!mongoose.isValidObjectId(req.params.id)) throw notFound('Feature')
    const f = await FeatureApproval.findByIdAndUpdate(
      req.params.id,
      { $set: { status: d.status, note: d.note ?? '', by: req.admin.name, at: new Date() } },
      { returnDocument: 'after' },
    ).lean()
    if (!f) throw notFound('Feature')
    const word = { testing: 'Back to testing', approved: 'Approved', changes: 'Changes asked' }[d.status]
    await audit(req, `${word}: ${f.title}${d.note ? ` — ${d.note}` : ''}`, f._id)
    res.json({ feature: featureOut(f) })
  }),
)
