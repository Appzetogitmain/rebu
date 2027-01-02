// Host Dashboard (the host's own ID dashboard in the app): one endpoint per
// section the client listed. Everything is read from the same ledger the rest
// of REBU uses (Earning, Withdrawal, Call, Live), so numbers always agree.
import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { toAdmins } from '../../core/realtime.js'
import { ah, paged, paging, parse } from '../../core/http.js'
import { badRequest } from '../../core/errors.js'
import { User, hostCategoryOf } from '../users/user.model.js'
import { Call } from '../calls/call.model.js'
import { Live } from '../lives/live.model.js'
import { Agency, HostApplication } from './hosts.models.js'
import { Earning } from '../earnings/earnings.models.js'
import { hostBalance, splitEarning } from '../wallet/economy.service.js'
import { getConfig } from '../config/config.service.js'
import { hostLevel, istDayKey, istDayStart } from './hosts.service.js'
import './availability.js' // working hours + auto-offline sweep
import { HOST_RULE_PAGES } from './rulePages.js'
import { ensureCode } from './referral.service.js'

export const dashRoutes = Router()

const r2 = n => Math.round((n || 0) * 100) / 100
const oid = v => new mongoose.Types.ObjectId(String(v))
const round2 = n => Math.round(n * 100) / 100
export const hostIdOf = id => String(id).slice(-6).toUpperCase()
const ageOf = dob => (dob ? Math.floor((Date.now() - new Date(dob)) / (365.25 * 864e5)) : null)
const DAY = 864e5

/** today | yesterday | week | month | all | custom (from/to YYYY-MM-DD, IST). */
function rangeOf(q = {}) {
  const r = q.range || 'month'
  if (r === 'today') return { range: r, from: istDayStart(0), to: null }
  if (r === 'yesterday') return { range: r, from: istDayStart(1), to: istDayStart(0) }
  if (r === 'week') return { range: r, from: istDayStart(6), to: null }
  if (r === 'month') return { range: r, from: istDayStart(29), to: null }
  if (r === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') && /^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) {
    const from = new Date(`${q.from}T00:00:00+05:30`)
    const to = new Date(new Date(`${q.to}T00:00:00+05:30`).getTime() + DAY)
    if (!(from < to) || to - from > 366 * DAY) throw badRequest('Pick a date range of up to one year.')
    return { range: r, from, to }
  }
  return { range: 'all', from: null, to: null }
}
const between = (field, { from, to }) => (from || to ? { [field]: { ...(from && { $gte: from }), ...(to && { $lt: to }) } } : {})

// Which "income type" an earning belongs to. Gifts and tickets during a live count as live income.
const CATEGORY = {
  $switch: {
    branches: [
      { case: { $eq: ['$ref.kind', 'Live'] }, then: 'live' },
      { case: { $eq: ['$source', 'ticket'] }, then: 'live' },
      { case: { $eq: ['$source', 'video'] }, then: 'video' },
      { case: { $eq: ['$source', 'voice'] }, then: 'audio' },
      { case: { $eq: ['$source', 'chat'] }, then: 'message' },
      { case: { $eq: ['$source', 'gift'] }, then: 'gift' },
      { case: { $eq: ['$source', 'bonus'] }, then: 'bonus' },
    ],
    default: 'other',
  },
}
const INCOME = ['audio', 'video', 'live', 'gift', 'message', 'bonus']

async function incomeBy(hostId, range) {
  const rows = await Earning.aggregate([
    { $match: { host: oid(hostId), status: { $ne: 'reversed' }, ...between('createdAt', range) } },
    { $group: { _id: CATEGORY, net: { $sum: '$net' }, gross: { $sum: '$gross' }, count: { $sum: 1 } } },
  ])
  const by = Object.fromEntries(INCOME.map(k => [k, 0]))
  let net = 0
  let gross = 0
  for (const r of rows) {
    if (r._id in by) by[r._id] = r2(r.net)
    net += r.net
    gross += r.gross
  }
  return { net: r2(net), gross: r2(gross), by }
}

// ---- 1 / 14 / 20  Overview: profile, account status, Host ID info ------------
dashRoutes.get(
  '/overview',
  ah(async (req, res) => {
    const u = req.user
    const h = u.host
    const level = hostLevel(h)
    const [callCounts, lives, agency, app, balance, today] = await Promise.all([
      Call.aggregate([{ $match: { host: u._id, status: 'ended', duration: { $gt: 0 } } }, { $group: { _id: '$type', n: { $sum: 1 } } }]),
      Live.find({ owner: u._id, warnings: { $exists: true, $ne: [] } }, { title: 1, warnings: 1 }).sort({ startedAt: -1 }).limit(20).lean(),
      h.agencyId ? Agency.findById(h.agencyId).lean() : null,
      HostApplication.findOne({ user: u._id, status: 'approved' }).sort({ reviewedAt: -1 }).lean(),
      hostBalance(u._id),
      incomeBy(u._id, rangeOf({ range: 'today' })),
    ])
    const calls = Object.fromEntries(callCounts.map(c => [c._id, c.n]))
    const warnings = [
      ...lives.flatMap(l => (l.warnings || []).map(w => ({ message: w.message, by: w.by, at: w.at || w.ts, where: `Live: ${l.title}` }))),
      ...(h.warnings || []).map(w => ({ message: w.message, by: w.by, at: w.at, where: 'From the REBU team' })),
    ]
      .sort((a, b) => new Date(b.at) - new Date(a.at))
    const suspended = h.status !== 'active' || u.status !== 'active'
    res.json({
      hostId: hostIdOf(u._id),
      id: String(u._id),
      name: h.displayName || u.name,
      photo: h.photos?.[0] || u.photos?.[0] || null,
      photos: h.photos || [],
      cover: h.cover || null,
      age: ageOf(u.dob),
      gender: u.gender,
      country: 'India',
      city: u.city || '',
      languages: h.languages || [],
      bio: h.bio || '',
      verified: !!u.verified,
      verification: u.verification?.status || 'none',
      rating: r2(h.rating ?? 5),
      ratingCount: h.ratingCount || 0,
      followers: u.followersCount || 0,
      totalCalls: (calls.voice || 0) + (calls.video || 0),
      audioCalls: calls.voice || 0,
      videoCalls: calls.video || 0,
      level,
      category: hostCategoryOf(level),
      phone: u.phone,
      email: u.email || '',
      registeredAt: u.createdAt,
      hostSince: h.approvedAt || app?.reviewedAt || null,
      accountType: agency ? 'Agency host' : 'Independent host',
      agency: agency ? { id: String(agency._id), name: agency.name, code: agency.code } : null,
      idCheck: app ? { type: app.id?.type || null, last4: app.id?.last4 || null, via: app.source || 'app', approvedBy: app.reviewedBy, approvedAt: app.reviewedAt } : null,
      status: {
        account: suspended ? (u.status === 'banned' || h.status === 'banned' ? 'banned' : 'suspended') : h.online ? 'active' : 'inactive',
        approved: !!h.approved,
        reason: u.statusReason || null,
        suspendedUntil: u.suspendedUntil || null,
        warnings,
        disabled: { audio: !!h.adminOff?.voice, video: !!h.adminOff?.video, live: !!h.adminOff?.live, reason: h.adminOffReason || null },
      },
      profileEdit: h.edit?.status ? { status: h.edit.status, reason: h.edit.reason || null, at: h.edit.at } : null,
      balance,
      today,
    })
  }),
)

// Cover photo (other profile fields already have their own endpoints).
dashRoutes.patch(
  '/profile',
  ah(async (req, res) => {
    const d = parse(z.object({ cover: z.union([z.literal(''), z.string().url()]) }).strict(), req.body)
    req.user.host.cover = d.cover || undefined
    await req.user.save()
    res.json({ cover: req.user.host.cover || null })
  }),
)

// ---- 2 / 3  Audio and video call sessions ------------------------------------
dashRoutes.get(
  '/calls',
  ah(async (req, res) => {
    const type = req.query.type === 'video' ? 'video' : 'voice'
    const range = rangeOf(req.query)
    const p = paging(req.query)
    const q = { host: req.user._id, type, ...between('createdAt', range) }
    const [stats, items, total] = await Promise.all([
      Call.aggregate([
        { $match: q },
        {
          $group: {
            _id: null,
            all: { $sum: 1 },
            // A call counts as answered the moment it connected, even if it lasted
            // under a second (that minute is still billed).
            answered: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$connectedAt', null] }, null] }, 1, 0] } },
            // Every ring the host did not take: they missed it, declined it, or the
            // caller gave up first ('cancelled').
            missed: { $sum: { $cond: [{ $in: ['$status', ['missed', 'declined', 'cancelled']] }, 1, 0] } },
            seconds: { $sum: '$duration' },
            // Money and paid minutes follow the ledger: a refunded call was reversed
            // (its Earning rows are 'reversed'), so it pays the host nothing.
            minutes: { $sum: { $cond: ['$refunded', 0, '$minutes'] } },
            earnings: { $sum: { $cond: ['$refunded', 0, '$hostNet'] } },
            refunded: { $sum: { $cond: ['$refunded', 1, 0] } },
            refundedAmount: { $sum: { $cond: ['$refunded', '$hostNet', 0] } },
            ratingSum: { $sum: { $ifNull: ['$rating', 0] } },
            rated: { $sum: { $cond: [{ $gt: ['$rating', 0] }, 1, 0] } },
          },
        },
      ]),
      Call.find(q).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).populate('caller', 'name photos').lean(),
      Call.countDocuments(q),
    ])
    const s = stats[0] || {}
    res.json({
      type,
      range: range.range,
      rate: req.user.host.rates?.[type] || 0,
      available: !!req.user.host.online && req.user.host.available?.[type] !== false,
      stats: {
        calls: s.answered || 0,
        missed: s.missed || 0,
        minutes: s.minutes || 0,
        talkSeconds: s.seconds || 0,
        avgSeconds: s.answered ? Math.round(s.seconds / s.answered) : 0,
        earnings: r2(s.earnings),
        refunded: s.refunded || 0,
        refundedAmount: r2(s.refundedAmount),
        rating: s.rated ? r2(s.ratingSum / s.rated) : null,
      },
      ...paged(
        items.map(c => ({
          id: String(c._id),
          caller: c.caller ? { id: String(c.caller._id), name: c.caller.name || 'User', photo: c.caller.photos?.[0] || null } : { name: 'User' },
          status: c.refunded ? 'refunded' : c.connectedAt ? 'answered' : c.status,
          refunded: !!c.refunded,
          duration: c.duration || 0,
          minutes: c.refunded ? 0 : c.minutes || 0,
          rate: c.rate,
          earnings: c.refunded ? 0 : r2(c.hostNet),
          gifts: c.giftCoins || 0,
          rating: c.rating || null,
          at: c.createdAt,
        })),
        total,
        p,
      ),
    })
  }),
)

// Gift units received in a live. `giftCount` counts units (a x5 gift is 5) but
// only exists on lives recorded through recordLiveGift; the earnings ledger is
// the authoritative record of gifts paid for. The larger of the two is the one
// that isn't missing anything, so neither source can make the number too low.
const giftsOf = (l, inc) => Math.max(l.giftCount || 0, inc.get(String(l._id))?.gifts || 0)

// ---- 4  Live streaming sessions ----------------------------------------------
dashRoutes.get(
  '/lives',
  ah(async (req, res) => {
    const range = rangeOf(req.query)
    const p = paging(req.query)
    const q = { owner: req.user._id, mode: { $in: ['live', 'premium'] }, ...between('startedAt', range) }
    // A session that is still running (or that ran past the end of the range)
    // only counts up to now / the end of the range, so "Time live" can never
    // show minutes from outside the period the host picked.
    const cap = range.to ? Math.min(range.to.getTime(), Date.now()) : Date.now()
    const secs = l => Math.max(0, (Math.min(l.endedAt ? new Date(l.endedAt).getTime() : cap, cap) - new Date(l.startedAt).getTime()) / 1000)
    const [lives, total, all, income] = await Promise.all([
      Live.find(q, { title: 1, mode: 1, status: 1, startedAt: 1, endedAt: 1, peak: 1, uniqueViewers: 1, diamonds: 1, chat: 1, comments: 1, giftCount: 1, gifters: 1, ticket: 1 }).sort({ startedAt: -1 }).skip(p.skip).limit(p.limit).lean(),
      Live.countDocuments(q),
      Live.find(q, { startedAt: 1, endedAt: 1, peak: 1, uniqueViewers: 1, giftCount: 1 }).lean(),
      Earning.aggregate([
        { $match: { host: req.user._id, status: { $ne: 'reversed' }, 'ref.kind': 'Live', ...between('createdAt', range) } },
        { $group: { _id: '$ref.id', net: { $sum: '$net' }, gifts: { $sum: { $cond: [{ $eq: ['$source', 'gift'] }, 1, 0] } } } },
      ]),
    ])
    const inc = new Map(income.map(x => [String(x._id), x]))
    const totalSecs = all.reduce((n, l) => n + secs(l), 0)
    const totalMinutes = Math.round(totalSecs / 60)
    res.json({
      range: range.range,
      stats: {
        sessions: all.length,
        minutes: totalMinutes,
        hours: Math.floor(totalMinutes / 60),
        restMinutes: totalMinutes % 60,
        viewers: all.reduce((n, l) => n + (l.uniqueViewers?.length || 0), 0),
        peak: all.reduce((n, l) => Math.max(n, l.peak || 0), 0),
        income: r2(income.reduce((n, x) => n + x.net, 0)),
        gifts: all.reduce((n, l) => n + giftsOf(l, inc), 0),
      },
      ...paged(
        lives.map(l => ({
          id: String(l._id),
          title: l.title,
          mode: l.mode,
          live: l.status === 'live',
          startedAt: l.startedAt,
          minutes: Math.round(secs(l) / 60),
          viewers: l.uniqueViewers?.length || 0,
          peak: l.peak || 0,
          comments: Math.max(l.comments || 0, (l.chat || []).filter(m => m.kind !== 'gift').length),
          gifts: giftsOf(l, inc),
          income: r2(inc.get(String(l._id))?.net),
          topGifters: (l.gifters || []).sort((a, b) => b.coins - a.coins).slice(0, 3).map(g => ({ name: g.name, coins: g.coins })),
        })),
        total,
        p,
      ),
    })
  }),
)

// ---- 5  Gifts -------------------------------------------------------------------
dashRoutes.get(
  '/gifts',
  ah(async (req, res) => {
    const range = rangeOf(req.query)
    const p = paging(req.query)
    const q = { host: req.user._id, source: 'gift', status: { $ne: 'reversed' }, ...between('createdAt', range) }
    const [items, total, totals, byGift, givers] = await Promise.all([
      Earning.find(q).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
      Earning.countDocuments(q),
      Earning.aggregate([{ $match: q }, { $group: { _id: null, count: { $sum: 1 }, coins: { $sum: '$coins' }, net: { $sum: '$net' } } }]),
      Earning.aggregate([{ $match: q }, { $group: { _id: '$detail', count: { $sum: 1 }, coins: { $sum: '$coins' } } }, { $sort: { coins: -1 } }, { $limit: 20 }]),
      Earning.aggregate([
        { $match: { ...q, from: { $ne: null } } },
        { $group: { _id: '$from', name: { $last: '$fromName' }, coins: { $sum: '$coins' }, count: { $sum: 1 } } },
        { $sort: { coins: -1 } },
        { $limit: 20 },
      ]),
    ])
    const t = totals[0] || {}
    res.json({
      range: range.range,
      stats: { count: t.count || 0, coins: t.coins || 0, earnings: r2(t.net) },
      collection: byGift.map(g => ({ gift: g._id || 'Gift', count: g.count, coins: g.coins })),
      ranking: givers.map((g, i) => ({ rank: i + 1, id: String(g._id), name: g.name || 'User', coins: g.coins, count: g.count })),
      ...paged(
        items.map(e => ({
          id: String(e._id),
          gift: e.detail || 'Gift',
          from: e.fromName || 'User',
          coins: e.coins,
          earnings: r2(e.net),
          where: e.ref?.kind === 'Live' ? 'Live' : e.ref?.kind === 'Call' ? 'Call' : e.ref?.kind === 'Room' ? 'Room' : 'Chat',
          at: e.createdAt,
        })),
        total,
        p,
      ),
    })
  }),
)

// ---- 6  Wallet ---------------------------------------------------------------------
const EARN_SOURCES = [
  ['video', 'Video calls'],
  ['voice', 'Audio calls'],
  ['chat', 'Messages'],
  ['gift', 'Gifts'],
  ['ticket', 'Live tickets'],
]

/**
 * How this host's coins turn into rupees, worked out with the same splitEarning() that pays her,
 * so her level discount, her own commission (if REBU set one) and her agency's cut are all included.
 */
async function earnRules(user) {
  const h = user.host || {}
  const { economy } = getConfig()
  const agencyDoc = h.agencyId ? await Agency.findById(h.agencyId, { name: 1, cut: 1, companyPct: 1, status: 1 }).lean() : null
  const level = h.levelOverride || h.level || 1
  const sources = EARN_SOURCES.map(([key, label]) => {
    const s = splitEarning({ source: key, coins: 100, agency: agencyDoc, level, commissionPct: h.commissionPct ?? null })
    const share = s.gross - s.commission
    return {
      key,
      label,
      commissionPct: s.commissionPct, // REBU's %
      agencyPct: share > 0 ? r2((s.agency / share) * 100) : 0, // agency's % of her part
      keepPct: s.gross > 0 ? r2((s.net / s.gross) * 100) : 0, // what she keeps, of the full value
      perCoin: Math.round(s.net * 100) / 10000, // ₹ she gets per coin (net of 100 coins / 100)
    }
  })
  const perMinute = k => {
    const coins = h.rates?.[k] || 0
    const s = splitEarning({ source: k, coins, agency: agencyDoc, level, commissionPct: h.commissionPct ?? null })
    return { coins, gross: s.gross, net: s.net }
  }
  const paysAgency = agencyDoc && agencyDoc.status !== 'suspended'
  return {
    coinInr: economy.coinInr,
    sources,
    perMinute: { video: perMinute('video'), voice: perMinute('voice') },
    agency: paysAgency ? { name: agencyDoc.name, cutPct: agencyDoc.cut ?? economy.agencyCut } : null,
    customCommission: typeof h.commissionPct === 'number',
    bonusNote: 'Bonuses from REBU have no commission.',
  }
}


dashRoutes.get(
  '/wallet',
  ah(async (req, res) => {
    const id = req.user._id
    const [balance, today, yesterday, week, month, all] = await Promise.all([
      hostBalance(id),
      incomeBy(id, rangeOf({ range: 'today' })),
      incomeBy(id, rangeOf({ range: 'yesterday' })),
      incomeBy(id, rangeOf({ range: 'week' })),
      incomeBy(id, rangeOf({ range: 'month' })),
      incomeBy(id, rangeOf({ range: 'all' })),
    ])
    const { economy } = getConfig()
    const rules = await earnRules(req.user)
    res.json({
      // total = everything not yet paid out = available + pending, so the three
      // numbers the app shows add up. `withdrawn` is money actually paid out.
      balance: { total: r2(balance.lifetime - balance.paidOut), available: balance.available, pending: r2(balance.onHold + balance.pendingPayout), onHold: balance.onHold, pendingPayout: balance.pendingPayout, withdrawn: balance.paidOut, lifetime: balance.lifetime },
      today,
      yesterday,
      week,
      month,
      all,
      minWithdraw: economy.minWithdraw,
      rules,
    })
  }),
)

// ---- 7  Transactions (earnings + withdrawals in one list) ----------------------------
const TX_TITLES = { video: 'Video call', voice: 'Audio call', chat: 'Message', gift: 'Gift received', ticket: 'Live entry', bonus: 'Bonus' }
const txId = (prefix, id) => `${prefix}${String(id).slice(-8).toUpperCase()}`
/** What the host sees instead of the paying user's name. */
const userCodeOf = id => (id ? `U${String(id).slice(-6).toUpperCase()}` : '')

// The six tabs the host sees → what they match in the Earning ledger.
// Bonuses and admin adjustments are NOT here: they live on the Withdrawals screen.
const TX_EARN = ['voice', 'video', 'gift', 'chat', 'ticket']
const TX_MATCH = {
  all: { source: { $in: TX_EARN } },
  voice: { source: 'voice' },
  video: { source: 'video' },
  // Gifts sent while the host was live, plus paid entry to a premium live.
  live_gift: { $or: [{ source: 'gift', 'ref.kind': 'Live' }, { source: 'ticket' }] },
  // Every other gift: in a call, in chat, or from her profile.
  gift: { source: 'gift', 'ref.kind': { $ne: 'Live' } },
  chat: { source: 'chat' },
}
// Calls are charged a minute at a time, so one call is many Earning rows.
const GROUPED = { voice: 1, video: 1 }

const txRow = e => ({
  id: String(e._id),
  txnId: txId('E', e._id),
  kind: e.net < 0 ? 'debit' : 'credit',
  type: e.source,
  userCode: userCodeOf(e.from),
  title: TX_TITLES[e.source] || 'Earning',
  detail: [e.detail, e.minutes ? `${e.minutes} min` : null].filter(Boolean).join(' · '),
  amount: r2(e.net),
  // How this line was worked out (stored when it was earned, so later price changes don't alter it).
  breakdown: { coins: e.coins || 0, gross: r2(e.gross), commission: r2(e.commission), commissionPct: e.commissionPct ?? null, agency: r2(e.agency), net: r2(e.net) },
  status: e.status === 'review' ? 'on hold' : e.status === 'reversed' ? 'reversed' : 'completed',
  at: e.createdAt,
})

/** One row per call: its minutes and what the host earned for the whole call. */
async function callRows(match, p) {
  const take = p.skip + p.limit
  const base = [{ $match: match }, { $group: { _id: '$ref.id', from: { $first: '$from' }, source: { $first: '$source' }, minutes: { $sum: '$minutes' }, coins: { $sum: '$coins' }, gross: { $sum: '$gross' }, commission: { $sum: '$commission' }, agency: { $sum: '$agency' }, net: { $sum: '$net' }, pcts: { $addToSet: '$commissionPct' }, review: { $max: { $cond: [{ $eq: ['$status', 'review'] }, 1, 0] } }, at: { $min: '$createdAt' } } }]
  const [out] = await Earning.aggregate([
    ...base,
    {
      $facet: {
        rows: [{ $sort: { at: -1 } }, { $skip: p.skip }, { $limit: p.limit }],
        count: [{ $count: 'n' }],
        totals: [{ $group: { _id: null, net: { $sum: '$net' }, minutes: { $sum: '$minutes' } } }],
      },
    },
  ])
  const rows = (out?.rows || []).map(g => ({
    id: String(g._id || g.at),
    txnId: txId('C', g._id || ''),
    kind: 'credit',
    type: g.source,
    userCode: userCodeOf(g.from),
    title: TX_TITLES[g.source],
    detail: `${g.minutes || 0} min`,
    amount: r2(g.net),
    minutes: g.minutes || 0,
    breakdown: { coins: g.coins || 0, gross: r2(g.gross), commission: r2(g.commission), commissionPct: g.pcts?.length === 1 ? g.pcts[0] : null, agency: r2(g.agency), net: r2(g.net), minutes: g.minutes || 0 },
    status: g.review ? 'on hold' : 'completed',
    at: g.at,
  }))
  const t = out?.totals?.[0]
  return { rows, total: out?.count?.[0]?.n || 0, totals: { count: out?.count?.[0]?.n || 0, net: r2(t?.net), minutes: t?.minutes || 0 }, take }
}

dashRoutes.get(
  '/transactions',
  ah(async (req, res) => {
    const f = parse(z.object({ filter: z.enum(['all', 'voice', 'video', 'live_gift', 'gift', 'chat']).default('all') }), req.query)
    const p = paging(req.query)
    const match = { host: req.user._id, ...TX_MATCH[f.filter] }
    if (GROUPED[f.filter]) {
      const g = await callRows(match, p)
      return res.json({ filter: f.filter, totals: g.totals, ...paged(g.rows, g.total, p) })
    }
    const [rows, total, sum] = await Promise.all([
      Earning.find(match).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
      Earning.countDocuments(match),
      Earning.aggregate([{ $match: match }, { $group: { _id: null, net: { $sum: '$net' }, minutes: { $sum: '$minutes' } } }]),
    ])
    const totals = { count: total, net: r2(sum[0]?.net), minutes: sum[0]?.minutes || 0 }
    res.json({ filter: f.filter, totals, ...paged(rows.map(txRow), total, p) })
  }),
)

// ---- 9  Agency --------------------------------------------------------------------------
dashRoutes.get(
  '/agency',
  ah(async (req, res) => {
    const h = req.user.host
    if (!h.agencyId) return res.json({ agency: null })
    const a = await Agency.findById(h.agencyId).lean()
    if (!a) return res.json({ agency: null })
    const month = rangeOf({ range: 'month' })
    const [mine, hosts, ranks] = await Promise.all([
      Earning.aggregate([
        { $match: { host: req.user._id, agencyId: a._id, status: { $ne: 'reversed' }, ...between('createdAt', month) } },
        { $group: { _id: null, gross: { $sum: '$gross' }, net: { $sum: '$net' }, agency: { $sum: '$agency' } } },
      ]),
      User.countDocuments({ 'host.approved': true, 'host.agencyId': a._id }),
      Earning.aggregate([
        { $match: { agencyId: a._id, status: { $ne: 'reversed' }, source: { $ne: 'bonus' }, ...between('createdAt', month) } },
        { $group: { _id: '$host', coins: { $sum: '$coins' } } },
        { $sort: { coins: -1 } },
      ]),
    ])
    const m = mine[0] || {}
    const myRank = ranks.findIndex(r => String(r._id) === String(req.user._id))
    res.json({
      agency: {
        id: String(a._id),
        name: a.name,
        code: a.code,
        status: a.status,
        city: a.city || '',
        manager: { name: a.owner || '', phone: a.phone || '', email: a.email || '' },
        cut: a.cut ?? getConfig().economy.agencyCut,
        rules: a.rules || '',
        joinedAt: h.agencyJoinedAt || h.approvedAt || null,
        hosts,
      },
      performance: {
        period: 'Last 30 days',
        earnedFromUsers: r2(m.gross),
        myEarnings: r2(m.net),
        agencyFromMe: r2(m.agency),
        rankInAgency: myRank >= 0 ? myRank + 1 : null,
        hostsEarning: ranks.length,
      },
    })
  }),
)

// ---- 15  Performance report ------------------------------------------------------------
/** Daily / weekly / monthly report for one host (also used by Admin → host page). */
export async function performanceOf(hostUser, periodIn) {
  const period = ['day', 'week', 'month'].includes(periodIn) ? periodIn : 'week'
  const days = period === 'day' ? 1 : period === 'week' ? 7 : 30
  const from = istDayStart(days - 1)
  const id = hostUser._id
  const dayExpr = d => ({ $dateToString: { format: '%Y-%m-%d', date: d, timezone: '+05:30' } })
  const [callDays, earnDays, lives, reviews] = await Promise.all([
    Call.aggregate([
      { $match: { host: id, createdAt: { $gte: from }, duration: { $gt: 0 } } },
      { $group: { _id: { d: dayExpr('$createdAt'), t: '$type' }, n: { $sum: 1 }, minutes: { $sum: '$minutes' } } },
    ]),
    Earning.aggregate([
      { $match: { host: id, createdAt: { $gte: from }, status: { $ne: 'reversed' } } },
      { $group: { _id: dayExpr('$createdAt'), net: { $sum: '$net' }, gifts: { $sum: { $cond: [{ $eq: ['$source', 'gift'] }, 1, 0] } } } },
    ]),
    Live.find({ owner: id, mode: { $in: ['live', 'premium'] }, startedAt: { $gte: from } }, { startedAt: 1, endedAt: 1 }).lean(),
    Call.find({ host: id, rating: { $gt: 0 } }, { rating: 1, createdAt: 1, caller: 1, type: 1 }).sort({ createdAt: -1 }).limit(10).populate('caller', 'name').lean(),
  ])
  const series = Array.from({ length: days }, (_, i) => {
    const date = istDayKey(istDayStart(days - 1 - i))
    const c = t => callDays.find(x => x._id.d === date && x._id.t === t)
    const e = earnDays.find(x => x._id === date)
    const ls = lives.filter(l => istDayKey(l.startedAt) === date)
    return {
      date,
      audioCalls: c('voice')?.n || 0,
      videoCalls: c('video')?.n || 0,
      minutes: (c('voice')?.minutes || 0) + (c('video')?.minutes || 0),
      lives: ls.length,
      liveMinutes: Math.round(ls.reduce((n, l) => n + Math.max(0, (Math.min(l.endedAt ? new Date(l.endedAt).getTime() : Date.now(), Date.now()) - new Date(l.startedAt).getTime()) / 60000), 0)),
      gifts: e?.gifts || 0,
      earnings: r2(e?.net),
    }
  })
  const sum = k => series.reduce((n, d) => n + d[k], 0)
  return {
    period,
    totals: {
      audioCalls: sum('audioCalls'),
      videoCalls: sum('videoCalls'),
      minutes: sum('minutes'),
      lives: sum('lives'),
      liveHours: r2(sum('liveMinutes') / 60),
      gifts: sum('gifts'),
      earnings: r2(sum('earnings')),
    },
    rating: r2(hostUser.host.rating ?? 5),
    ratingCount: hostUser.host.ratingCount || 0,
    reviews: reviews.map(r => ({ rating: r.rating, from: r.caller?.name || 'User', type: r.type, at: r.createdAt })),
    series,
  }
}
dashRoutes.get('/performance', ah(async (req, res) => res.json(await performanceOf(req.user, req.query.period))))

// ---- 10  Ranking, badges, rewards --------------------------------------------------------
const BADGES = [
  { key: 'first_call', title: 'First call', desc: 'Finish your first paid call', metric: 'calls', goal: 1 },
  { key: 'calls_100', title: '100 calls', desc: 'Finish 100 paid calls', metric: 'calls', goal: 100 },
  { key: 'calls_1000', title: '1,000 calls', desc: 'Finish 1,000 paid calls', metric: 'calls', goal: 1000 },
  { key: 'minutes_1000', title: 'Talk star', desc: '1,000 paid call minutes', metric: 'minutes', goal: 1000 },
  { key: 'minutes_10000', title: 'Talk legend', desc: '10,000 paid call minutes', metric: 'minutes', goal: 10000 },
  { key: 'lives_10', title: 'Live regular', desc: 'Go live 10 times', metric: 'lives', goal: 10 },
  { key: 'gifts_100', title: 'Gift magnet', desc: 'Receive 100 gifts', metric: 'gifts', goal: 100 },
  { key: 'followers_1000', title: 'Fan favourite', desc: 'Reach 1,000 followers', metric: 'followers', goal: 1000 },
  { key: 'rated', title: 'Top rated', desc: 'Keep a 4.8★ rating over 20 rated calls', metric: 'rating', goal: 1 },
]

export const hiddenHosts = () => User.distinct('_id', { 'host.rankHidden': true })
async function rankIn(hostId, from) {
  const hidden = await hiddenHosts()
  const rows = await Earning.aggregate([
    { $match: { createdAt: { $gte: from }, host: { $nin: hidden }, source: { $in: ['video', 'voice', 'chat', 'gift', 'ticket'] }, status: { $ne: 'reversed' } } },
    { $group: { _id: '$host', coins: { $sum: '$coins' } } },
    { $sort: { coins: -1 } },
  ])
  const i = rows.findIndex(r => String(r._id) === String(hostId))
  return { rank: i >= 0 ? i + 1 : null, points: i >= 0 ? rows[i].coins : 0, hosts: rows.length }
}

dashRoutes.get(
  '/rewards',
  ah(async (req, res) => {
    const u = req.user
    const id = u._id
    const weekStart = (() => {
      const d = istDayStart(0)
      const dow = new Date(d.getTime() + 330 * 60000).getUTCDay() // 0 = Sunday, IST
      return new Date(d.getTime() - ((dow + 6) % 7) * DAY) // Monday
    })()
    const monthStart = new Date(`${istDayKey(Date.now()).slice(0, 7)}-01T00:00:00+05:30`)
    const [day, week, month, calls, lives, gifts] = await Promise.all([
      rankIn(id, istDayStart(0)),
      rankIn(id, weekStart),
      rankIn(id, monthStart),
      Call.aggregate([{ $match: { host: id, duration: { $gt: 0 } } }, { $group: { _id: null, n: { $sum: 1 }, minutes: { $sum: '$minutes' } } }]),
      Live.countDocuments({ owner: id, mode: { $in: ['live', 'premium'] } }),
      Earning.countDocuments({ host: id, source: 'gift', status: { $ne: 'reversed' } }),
    ])
    const stats = {
      calls: calls[0]?.n || 0,
      minutes: calls[0]?.minutes || 0,
      lives,
      gifts,
      followers: u.followersCount || 0,
      rating: (u.host.ratingCount || 0) >= 20 && (u.host.rating || 0) >= 4.8 ? 1 : 0,
    }
    const level = hostLevel(u.host)
    res.json({
      ranking: { day, week, month },
      level,
      category: hostCategoryOf(level),
      badges: BADGES.map(b => ({ ...b, value: Math.min(stats[b.metric], b.goal), earned: stats[b.metric] >= b.goal })),
      stats,
    })
  }),
)

// ---- 17  Availability & working schedule ---------------------------------------------------
const hhmm = z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM')])
const availOut = h => ({
  disabled: { video: !!h.adminOff?.video, voice: !!h.adminOff?.voice, live: !!h.adminOff?.live, reason: h.adminOffReason || null },
  online: !!h.online,
  video: !!h.online && h.available?.video !== false,
  voice: !!h.online && h.available?.voice !== false,
  liveOn: h.liveOn !== false,
  busyMode: !!h.busyMode,
  dnd: !!h.dnd,
  autoOfflineMins: h.autoOfflineMins || 0,
  schedule: {
    enabled: !!h.schedule?.enabled,
    days: h.schedule?.days || [1, 2, 3, 4, 5, 6],
    start: h.schedule?.start || '10:00',
    end: h.schedule?.end || '22:00',
    breakStart: h.schedule?.breakStart || '',
    breakEnd: h.schedule?.breakEnd || '',
    video: h.schedule?.video !== false,
    voice: h.schedule?.voice !== false,
  },
})

dashRoutes.get('/availability', ah(async (req, res) => res.json(availOut(req.user.host))))

dashRoutes.patch(
  '/availability',
  ah(async (req, res) => {
    const d = parse(
      z
        .object({
          liveOn: z.boolean().optional(),
          busyMode: z.boolean().optional(),
          dnd: z.boolean().optional(),
          autoOfflineMins: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(60), z.literal(120)]).optional(),
          schedule: z
            .object({
              enabled: z.boolean().optional(),
              days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
              start: hhmm.optional(),
              end: hhmm.optional(),
              breakStart: hhmm.optional(),
              breakEnd: hhmm.optional(),
              video: z.boolean().optional(),
              voice: z.boolean().optional(),
            })
            .strict()
            .optional(),
        })
        .strict(),
      req.body,
    )
    const h = req.user.host
    for (const k of ['liveOn', 'busyMode', 'dnd', 'autoOfflineMins']) if (d[k] !== undefined) h[k] = d[k]
    if (d.schedule) {
      const s = { ...availOut(h).schedule, ...d.schedule }
      if (s.enabled && !(s.start && s.end && s.start < s.end)) throw badRequest('Working hours: the end time must be after the start time.')
      if (s.enabled && !s.days.length) throw badRequest('Pick at least one working day.')
      if ((s.breakStart || s.breakEnd) && !(s.breakStart && s.breakEnd && s.breakStart < s.breakEnd)) throw badRequest('Break: set both times, end after start.')
      if (s.enabled && !s.video && !s.voice) throw badRequest('Choose audio, video or both for your working hours.')
      h.schedule = { ...s, lastState: undefined }
    }
    await req.user.save()
    toAdmins('user:updated', { id: String(req.user._id) })
    res.json(availOut(h))
  }),
)

// ---- 11  Notification settings ------------------------------------------------------------------
const PREF_KEYS = ['calls', 'live', 'gifts', 'messages', 'wallet', 'bonus', 'agency', 'announcements']
dashRoutes.get('/notifications', ah(async (req, res) => res.json({ prefs: Object.fromEntries(PREF_KEYS.map(k => [k, req.user.notifPrefs?.[k] !== false])) })))
dashRoutes.patch(
  '/notifications',
  ah(async (req, res) => {
    const d = parse(z.object(Object.fromEntries(PREF_KEYS.map(k => [k, z.boolean().optional()]))).strict(), req.body)
    req.user.notifPrefs = { ...Object.fromEntries(PREF_KEYS.map(k => [k, req.user.notifPrefs?.[k] !== false])), ...d }
    await req.user.save()
    res.json({ prefs: req.user.notifPrefs })
  }),
)

// ---- 19  Rules & guidelines (pages edited in Admin → Pages & policies) -----------------------------
// ---- 18. Invite & refer ------------------------------------------------
// Her code, the people who used it, and what they have paid her so far.
dashRoutes.get(
  '/referrals',
  ah(async (req, res) => {
    const me = await User.findById(req.user._id, { referral: 1, name: 1 })
    const { referral } = getConfig()
    // Older hosts were approved before codes were stored; give them one now.
    if (!me.referral?.code) {
      await ensureCode(me)
      await me.save()
    }
    const id = oid(req.user._id)
    const [people, earned] = await Promise.all([
      User.find({ 'referral.referredBy': id }, { name: 1, photos: 1, 'host.approved': 1, 'host.displayName': 1, 'host.photos': 1, 'referral.referredAt': 1, createdAt: 1 })
        .sort({ 'referral.referredAt': -1 })
        .limit(100)
        .lean(),
      Earning.aggregate([
        { $match: { host: id, source: 'referral', status: { $ne: 'reversed' } } },
        { $group: { _id: null, total: { $sum: '$net' } } },
      ]),
    ])
    res.json({
      code: me.referral?.code || hostIdOf(req.user._id),
      enabled: !!referral.enabled,
      // What the host is promised, so the screen never hardcodes the numbers.
      terms: {
        signupBonus: referral.hostSignupBonus,
        earningPct: referral.earningPct,
        minHostEarnings: referral.minHostEarnings,
      },
      earnings: round2(earned[0]?.total || 0),
      count: people.length,
      people: people.map(p => ({
        id: String(p._id),
        name: p.host?.displayName || p.name || 'REBU user',
        photo: p.host?.photos?.[0] || p.photos?.[0] || null,
        isHost: !!p.host?.approved,
        joinedAt: p.referral?.referredAt || p.createdAt,
      })),
    })
  }),
)

dashRoutes.get('/rules', ah(async (req, res) => res.json({ pages: HOST_RULE_PAGES.map(p => ({ slug: p.slug, title: p.title })) })))
