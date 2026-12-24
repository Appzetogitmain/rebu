// Admin → full control of each Host ID (client's list, 2026-12-17):
//  - per-host controls: audio / video / live on-off, own commission %, hide from rankings
//  - warnings (shown in her Account status, with a push)
//  - performance report per host, and a performance & ranking table for all hosts
//  - profile edit approval queue
import { Router } from 'express'
import { z } from 'zod'
import { ah, paged, paging, parse } from '../../core/http.js'
import { badRequest, conflict, notFound } from '../../core/errors.js'
import { requireAdmin } from '../../core/auth.js'
import { toUser } from '../../core/realtime.js'
import { Admin } from '../admins/admin.model.js'
import { audit } from '../audit/audit.model.js'
import { User, hostCategoryOf } from '../users/user.model.js'
import { Call } from '../calls/call.model.js'
import { Live } from '../lives/live.model.js'
import { Earning, Withdrawal } from '../earnings/earnings.models.js'
import { HostProfileEdit } from '../hosts/hosts.models.js'
import { hostLevel, istDayStart } from '../hosts/hosts.service.js'
import { hostIdOf, performanceOf } from '../hosts/dashboard.routes.js'
import { accountChanged } from './admin.util.js'
import { notify } from '../notifications/notifications.js'

const r2 = n => Math.round((n || 0) * 100) / 100
const isId = s => /^[a-f\d]{24}$/i.test(String(s || ''))

async function loadHost(id) {
  if (!isId(id)) throw notFound('Host')
  const u = await User.findOne({ _id: id, 'host.approved': true })
  if (!u) throw notFound('Host')
  return u
}

export const hostControlAdmin = Router()

// ---- Performance & ranking for all hosts (sidebar: Host performance) --------------------
const PERIOD_DAYS = { day: 1, week: 7, month: 30 }
hostControlAdmin.get(
  '/performance',
  requireAdmin(Admin, 'host_performance', 'hosts'),
  ah(async (req, res) => {
    const period = PERIOD_DAYS[req.query.period] ? req.query.period : 'week'
    const from = istDayStart(PERIOD_DAYS[period] - 1)
    const sortKey = ['points', 'earnings', 'minutes', 'calls', 'liveHours', 'gifts', 'rating'].includes(req.query.sort) ? req.query.sort : 'points'
    const hosts = await User.find({ 'host.approved': true }, { name: 1, phone: 1, photos: 1, host: 1 }).lean()
    const ids = hosts.map(h => h._id)
    const [calls, earn, lives] = await Promise.all([
      Call.aggregate([
        { $match: { host: { $in: ids }, createdAt: { $gte: from }, duration: { $gt: 0 } } },
        { $group: { _id: { h: '$host', t: '$type' }, n: { $sum: 1 }, minutes: { $sum: '$minutes' } } },
      ]),
      Earning.aggregate([
        { $match: { host: { $in: ids }, createdAt: { $gte: from }, status: { $ne: 'reversed' } } },
        {
          $group: {
            _id: '$host',
            net: { $sum: '$net' },
            points: { $sum: { $cond: [{ $in: ['$source', ['video', 'voice', 'chat', 'gift', 'ticket']] }, '$coins', 0] } },
            gifts: { $sum: { $cond: [{ $eq: ['$source', 'gift'] }, 1, 0] } },
          },
        },
      ]),
      Live.find({ owner: { $in: ids }, startedAt: { $gte: from }, mode: { $in: ['live', 'premium'] } }, { owner: 1, startedAt: 1, endedAt: 1 }).lean(),
    ])
    const key = id => String(id)
    const c = new Map()
    for (const x of calls) {
      const k = key(x._id.h)
      const v = c.get(k) || { audio: 0, video: 0, minutes: 0 }
      v[x._id.t === 'video' ? 'video' : 'audio'] += x.n
      v.minutes += x.minutes
      c.set(k, v)
    }
    const e = new Map(earn.map(x => [key(x._id), x]))
    const l = new Map()
    for (const x of lives) {
      const v = l.get(key(x.owner)) || { n: 0, mins: 0 }
      v.n++
      v.mins += ((x.endedAt ? new Date(x.endedAt) : new Date()) - new Date(x.startedAt)) / 60000
      l.set(key(x.owner), v)
    }
    const q = String(req.query.q || '').trim().toLowerCase()
    let rows = hosts.map(h => {
      const k = key(h._id)
      const cc = c.get(k) || { audio: 0, video: 0, minutes: 0 }
      const ee = e.get(k) || {}
      const ll = l.get(k) || { n: 0, mins: 0 }
      const level = hostLevel(h.host)
      return {
        id: k,
        hostId: hostIdOf(h._id),
        name: h.host.displayName || h.name,
        phone: h.phone,
        avatar: h.host.photos?.[0] || h.photos?.[0] || null,
        level,
        category: hostCategoryOf(level),
        status: h.host.status,
        rankHidden: !!h.host.rankHidden,
        audioCalls: cc.audio,
        videoCalls: cc.video,
        calls: cc.audio + cc.video,
        minutes: cc.minutes,
        lives: ll.n,
        liveHours: r2(ll.mins / 60),
        gifts: ee.gifts || 0,
        points: ee.points || 0,
        earnings: r2(ee.net),
        rating: r2(h.host.rating ?? 5),
        ratingCount: h.host.ratingCount || 0,
      }
    })
    // Rank among visible hosts by points (coins users spent on her), like the app's leaderboard.
    const ranked = rows.filter(r => !r.rankHidden && r.points > 0).sort((a, b) => b.points - a.points)
    ranked.forEach((r, i) => (r.rank = i + 1))
    // Level filter on the level she works at (an admin override counts).
    if (req.query.level) rows = rows.filter(r => r.level === Number(req.query.level))
    if (q) rows = rows.filter(r => r.name.toLowerCase().includes(q) || String(r.phone).includes(q) || r.hostId.toLowerCase() === q)
    const dir = req.query.dir === 'asc' ? -1 : 1
    rows.sort((a, b) => dir * ((b[sortKey] || 0) - (a[sortKey] || 0)))
    const pg = paging(req.query)
    const totals = rows.reduce(
      (t, r) => ({ calls: t.calls + r.calls, minutes: t.minutes + r.minutes, liveHours: r2(t.liveHours + r.liveHours), gifts: t.gifts + r.gifts, earnings: r2(t.earnings + r.earnings), active: t.active + (r.calls || r.lives ? 1 : 0) }),
      { calls: 0, minutes: 0, liveHours: 0, gifts: 0, earnings: 0, active: 0 },
    )
    res.json({ period, sort: sortKey, totals, hosts: rows.length, ...paged(rows.slice(pg.skip, pg.skip + pg.limit), rows.length, pg) })
  }),
)

// ---- One host's performance report -------------------------------------------------------------
hostControlAdmin.get(
  '/:id/performance',
  requireAdmin(Admin, 'hosts', 'host_performance'),
  ah(async (req, res) => res.json(await performanceOf(await loadHost(req.params.id), req.query.period))),
)

// ---- Her statement: every earning and payout, newest first, with the balance after each --------
const SOURCE = { video: 'Video call', voice: 'Audio call', chat: 'Messages', gift: 'Gift', ticket: 'Live ticket', bonus: 'Bonus / adjustment' }
hostControlAdmin.get(
  '/:id/statement',
  requireAdmin(Admin, 'hosts'),
  ah(async (req, res) => {
    const u = await loadHost(req.params.id)
    const [earn, wds] = await Promise.all([
      Earning.find({ host: u._id }, { source: 1, fromName: 1, coins: 1, gross: 1, commission: 1, commissionPct: 1, agency: 1, net: 1, minutes: 1, detail: 1, status: 1, createdAt: 1, ref: 1 }).lean(),
      Withdrawal.find({ host: u._id }, { amount: 1, tds: 1, tdsPct: 1, transferFee: 1, transferFeePct: 1, fee: 1, net: 1, status: 1, method: 1, utr: 1, createdAt: 1 }).lean(),
    ])
    const rows = [
      ...earn.map(e => ({
        id: String(e._id),
        kind: 'earning',
        at: e.createdAt,
        title: SOURCE[e.source] || e.source,
        sub: [e.fromName, e.detail].filter(Boolean).join(' · '),
        coins: e.coins,
        gross: r2(e.gross),
        commission: r2(e.commission),
        commissionPct: e.commissionPct ?? null,
        agency: r2(e.agency),
        amount: r2(e.net),
        status: e.status,
        // Reversed earnings don't count; ones under review are held back from what she can withdraw.
        counts: e.status !== 'reversed',
      })),
      ...wds.map(w => ({
        id: String(w._id),
        kind: 'withdrawal',
        at: w.createdAt,
        title: 'Withdrawal',
        sub: [
          w.method?.label,
          w.utr ? `UTR ${w.utr}` : null,
          w.tds > 0 || w.transferFee > 0
            ? `TDS ₹${r2(w.tds || 0)} · Transfer fee ₹${r2(w.transferFee || 0)}`
            : w.fee
            ? `fee ₹${r2(w.fee)}`
            : null,
        ].filter(Boolean).join(' · '),
        amount: -r2(w.amount),
        status: w.status,
        counts: w.status !== 'rejected',
      })),
    ].sort((a, b) => new Date(a.at) - new Date(b.at))
    let bal = 0
    for (const r of rows) {
      if (r.counts) bal = r2(bal + r.amount)
      r.balance = bal
    }
    const sum = (k, pred) => r2(rows.filter(pred).reduce((n, r) => n + (r[k] || 0), 0))
    const totals = {
      coins: sum('coins', r => r.kind === 'earning' && r.counts),
      gross: sum('gross', r => r.kind === 'earning' && r.counts),
      commission: sum('commission', r => r.kind === 'earning' && r.counts),
      agency: sum('agency', r => r.kind === 'earning' && r.counts),
      earned: sum('amount', r => r.kind === 'earning' && r.counts),
      withdrawn: -sum('amount', r => r.kind === 'withdrawal' && r.counts),
      onHold: sum('amount', r => r.kind === 'earning' && r.status === 'review'),
      balance: bal,
    }
    const pg = paging(req.query)
    rows.reverse()
    res.json({ totals, ...paged(rows.slice(pg.skip, pg.skip + pg.limit), rows.length, pg) })
  }),
)

// ---- Per-host controls ---------------------------------------------------------------------------
hostControlAdmin.patch(
  '/:id/controls',
  requireAdmin(Admin, 'hosts'),
  ah(async (req, res) => {
    const d = parse(
      z
        .object({
          audio: z.boolean().optional(), // true = enabled
          video: z.boolean().optional(),
          live: z.boolean().optional(),
          reason: z.string().trim().max(300).optional(),
          commissionPct: z.number().min(0).max(90).nullable().optional(),
          rankHidden: z.boolean().optional(),
        })
        .strict(),
      req.body,
    )
    const u = await loadHost(req.params.id)
    const h = u.host
    const what = []
    const turnedOff = []
    for (const [k, f, label] of [['audio', 'voice', 'Audio calls'], ['video', 'video', 'Video calls'], ['live', 'live', 'Live streaming']]) {
      if (d[k] === undefined) continue
      const off = !d[k]
      if (!!h.adminOff?.[f] === off) continue
      h.adminOff = { ...(h.adminOff?.toObject?.() || h.adminOff || {}), [f]: off }
      what.push(`${label} ${off ? 'disabled' : 'enabled'}`)
      if (off) turnedOff.push(label.toLowerCase())
    }
    if (turnedOff.length && !d.reason) throw badRequest('Give a reason for turning this off (she will see it).')
    if (d.reason !== undefined && turnedOff.length) h.adminOffReason = d.reason
    if (!h.adminOff?.voice && !h.adminOff?.video && !h.adminOff?.live) h.adminOffReason = undefined
    // A locked call type stops at once; she stays online for the other one if it's still on.
    if (h.adminOff?.video) h.available = { ...(h.available?.toObject?.() || h.available || {}), video: false }
    if (h.adminOff?.voice) h.available = { ...(h.available?.toObject?.() || h.available || {}), voice: false }
    h.online = !!(h.online && ((h.available?.video !== false && !h.adminOff?.video) || (h.available?.voice !== false && !h.adminOff?.voice)))
    if ('commissionPct' in d && d.commissionPct !== (h.commissionPct ?? null)) {
      h.commissionPct = d.commissionPct
      what.push(d.commissionPct === null ? 'Commission back to normal rules' : `Commission set to ${d.commissionPct}%`)
    }
    if (d.rankHidden !== undefined && d.rankHidden !== !!h.rankHidden) {
      h.rankHidden = d.rankHidden
      what.push(d.rankHidden ? 'Hidden from rankings' : 'Shown in rankings')
    }
    if (!what.length) return res.json({ controls: controlsOf(h) })
    await u.save()
    toUser(u._id, 'host:availability', {
      online: h.online,
      available: { video: !!h.online && h.available?.video !== false && !h.adminOff?.video, voice: !!h.online && h.available?.voice !== false && !h.adminOff?.voice },
      reason: 'admin',
    })
    accountChanged(u._id)
    if (turnedOff.length) {
      notify(u._id, {
        kind: 'safety',
        title: `REBU turned off ${turnedOff.join(' and ')} for your account`,
        body: d.reason,
        deeplink: 'rebu://host',
        push: 'always',
      })
    }
    await audit(req, `${what.join('; ')}${d.reason && turnedOff.length ? ` — ${d.reason}` : ''}`, u._id)
    res.json({ controls: controlsOf(h) })
  }),
)
export const controlsOf = h => ({
  audio: !h.adminOff?.voice,
  video: !h.adminOff?.video,
  live: !h.adminOff?.live,
  reason: h.adminOffReason || '',
  commissionPct: h.commissionPct ?? null,
  rankHidden: !!h.rankHidden,
})

// ---- Warnings ---------------------------------------------------------------------------------------
hostControlAdmin.post(
  '/:id/warn',
  requireAdmin(Admin, 'hosts'),
  ah(async (req, res) => {
    const { message } = parse(z.object({ message: z.string().trim().min(5).max(500) }), req.body)
    const u = await loadHost(req.params.id)
    const w = { message, by: req.admin.name, at: new Date() }
    await User.updateOne({ _id: u._id }, { $push: { 'host.warnings': { $each: [w], $slice: -50 } } })
    notify(u._id, { kind: 'safety', title: 'Warning from REBU', body: message, deeplink: 'rebu://host', push: 'always' })
    toUser(u._id, 'host:warning', w)
    await audit(req, `Warned host — ${message}`, u._id)
    res.status(201).json({ warning: w })
  }),
)

// ---- Profile edit approval (mounted at /admin/host-edits) -------------------------------------------
export const hostEditsAdmin = Router()
hostEditsAdmin.use(requireAdmin(Admin, 'applications', 'hosts'))

hostEditsAdmin.get(
  '/',
  ah(async (req, res) => {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending'
    const pg = paging(req.query)
    const [rows, total, counts] = await Promise.all([
      HostProfileEdit.find({ status }).sort({ createdAt: status === 'pending' ? 1 : -1 }).skip(pg.skip).limit(pg.limit).lean(),
      HostProfileEdit.countDocuments({ status }),
      HostProfileEdit.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    ])
    const users = new Map((await User.find({ _id: { $in: rows.map(r => r.host) } }, { name: 1, phone: 1, host: 1 }).lean()).map(u => [String(u._id), u]))
    res.json({
      counts: Object.fromEntries(counts.map(c => [c._id, c.n])),
      ...paged(
        rows.map(r => {
          const u = users.get(String(r.host))
          return {
            id: String(r._id),
            host: { id: String(r.host), hostId: hostIdOf(r.host), name: u?.host?.displayName || u?.name || 'Host', phone: u?.phone },
            after: { name: r.name, photos: r.photos || [], bio: r.bio || '' },
            before: { name: r.before?.name, photos: r.before?.photos || [], bio: r.before?.bio || '' },
            status: r.status,
            reason: r.reason || '',
            reviewedBy: r.reviewedBy,
            reviewedAt: r.reviewedAt,
            submittedAt: r.createdAt,
          }
        }),
        total,
        pg,
      ),
    })
  }),
)

async function decide(req, approve) {
  const { reason } = parse(z.object({ reason: z.string().trim().max(300).optional() }), req.body || {})
  if (!approve && !reason) throw badRequest('Give a reason she will see.')
  if (!isId(req.params.id)) throw notFound('Profile edit')
  const e = await HostProfileEdit.findOneAndUpdate(
    { _id: req.params.id, status: 'pending' },
    { status: approve ? 'approved' : 'rejected', reason: reason || '', reviewedBy: req.admin.name, reviewedAt: new Date() },
    { returnDocument: 'after' },
  )
  if (!e) throw conflict('This change has already been reviewed.')
  const u = await User.findById(e.host)
  if (u?.host) {
    if (approve) {
      u.host.displayName = e.name
      u.host.photos = e.photos
      u.host.bio = e.bio
    }
    u.host.edit = approve ? { status: null } : { status: 'rejected', reason, at: new Date() }
    await u.save()
    accountChanged(u._id)
    notify(u._id, {
      kind: 'host',
      title: approve ? 'Your profile changes are live ✓' : 'Your profile changes weren’t approved',
      body: approve ? 'Users now see your new name, photos and bio.' : reason,
      deeplink: 'rebu://host',
      push: 'always',
    })
  }
  await audit(req, `${approve ? 'Approved' : 'Rejected'} profile edit${reason ? ` — ${reason}` : ''}`, e.host)
  return e
}
hostEditsAdmin.post('/:id/approve', ah(async (req, res) => res.json({ edit: await decide(req, true) })))
hostEditsAdmin.post('/:id/reject', ah(async (req, res) => res.json({ edit: await decide(req, false) })))
