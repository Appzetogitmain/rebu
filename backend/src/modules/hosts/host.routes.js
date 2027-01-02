import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { ah, paged, paging, parse } from '../../core/http.js'
import { ApiError, badRequest, conflict, forbidden, notFound } from '../../core/errors.js'
import { requireHost } from '../../core/auth.js'
import { toAdmins, toUser } from '../../core/realtime.js'
import { User, hostCategoryOf } from '../users/user.model.js'
import { hostTargetRoutes } from './targets.js'
import { dashRoutes } from './dashboard.routes.js'
import { hostUserRoutes } from './userDirectory.js'
import { submitProfileEdit } from './profileEdits.js'
import { Live } from '../lives/live.model.js'
import { Agency, HostApplication, HostKyc, PayoutMethod } from './hosts.models.js'
import { bankFields, kycOut, upiField } from './kyc.service.js'
import { validateCode } from './referral.service.js'
import { Dispute, Earning, Withdrawal } from '../earnings/earnings.models.js'
import { hostBalance, withTxn } from '../wallet/economy.service.js'
import { getConfig } from '../config/config.service.js'
import {
  activeAgency,
  ageOn,
  applicationFlags,
  approveApplication,
  hostLevel,
  istDayKey,
  istDayStart,
  levelCap,
  maskAccount,
} from './hosts.service.js'

export const hostRoutes = Router()

const round2 = n => Math.round(n * 100) / 100
const oid = id => new mongoose.Types.ObjectId(String(id))
const SOURCES = ['video', 'voice', 'chat', 'gift', 'ticket', 'bonus']

/** Throws 400 unless both rates are listed tiers within the level's cap. */
export function checkRates(rates, level) {
  const { rateTiers } = getConfig()
  const cap = levelCap(level)
  const errs = []
  for (const k of ['video', 'voice']) {
    if (rates[k] === undefined) continue
    if (!rateTiers[k].includes(rates[k])) errs.push({ path: `rates.${k}`, message: `Choose one of ${rateTiers[k].join(', ')}` })
    else if (rates[k] > cap) errs.push({ path: `rates.${k}`, message: `Level ${level} hosts can charge up to ${cap} coins/min` })
  }
  if (errs.length) throw badRequest('Some prices are not allowed.', errs)
}

// ---- Application ------------------------------------------------------------

const appOut = a =>
  a && {
    id: String(a._id),
    status: a.status,
    reasons: a.reasons,
    name: a.name,
    gender: a.gender,
    dob: a.dob,
    languages: a.languages,
    bio: a.bio,
    photos: a.photos,
    idType: a.get('id.type'),
    idLast4: a.get('id.last4'),
    agencyCode: a.agencyCode,
    rates: a.rates,
    reviewedAt: a.reviewedAt,
    createdAt: a.createdAt,
  }

export function applicationSchema() {
  const { hostApply } = getConfig().settings
  const url = z.string().trim().url()
  return z.object({
    name: z.string().trim().min(2).max(40),
    gender: z.enum(['Female', 'Male', 'Other']),
    dob: z.coerce.date().refine(d => !Number.isNaN(d.getTime()), 'Invalid date'),
    languages: z.array(z.string().trim().min(2).max(20)).min(1).max(6),
    bio: z.string().trim().max(300).optional().default(''),
    photos: z.array(url).min(1).max(4),
    selfie: hostApply.requireSelfie ? url : url.optional(),
    id: hostApply.requireId
      ? z.object({
          type: z.enum(hostApply.idTypes),
          last4: z.string().trim().regex(/^[A-Za-z0-9]{4}$/, 'Last 4 characters of the ID'),
          photo: url,
        })
      : z.object({ type: z.enum(hostApply.idTypes), last4: z.string().trim().regex(/^[A-Za-z0-9]{4}$/), photo: url.optional() }).optional(),
    // PAN: the app form collects it next to Aadhaar. Number only, no photo.
    pan: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'PAN looks like ABCDE1234F')
      .optional()
      .nullable(),
    agencyCode: z.string().trim().toUpperCase().max(20).optional().nullable(),
    referralCode: z.string().trim().toUpperCase().max(20).optional().nullable(),
    rates: z.object({ video: z.number().int(), voice: z.number().int() }),
  })
}

hostRoutes.post(
  '/application',
  ah(async (req, res) => {
    const { settings } = getConfig()
    if (settings.features?.hostApplications === false) throw forbidden('Host applications are closed right now.')
    // The app currently sends `agency`; accept it as an alias.
    const body = { ...req.body, agencyCode: req.body?.agencyCode ?? req.body?.agency }
    const data = parse(applicationSchema(), body)
    // Hosting is open to women only (settings.hostApply.womenOnly). The profile
    // gender has to match too, so the form can't simply claim it.
    if (settings.hostApply.womenOnly && (data.gender !== 'Female' || (req.user.gender && req.user.gender !== 'Female'))) {
      throw new ApiError(403, 'women_only', 'Hosting on REBU is open to women only.')
    }
    if (ageOn(data.dob) < settings.hostApply.minAge) throw badRequest(`You must be ${settings.hostApply.minAge} or older to host.`)
    checkRates(data.rates, 1)

    if (req.user.host?.approved) throw conflict('You are already a host.')
    if (await HostApplication.exists({ user: req.user._id, status: 'pending' })) {
      throw conflict('Your application is already under review.')
    }
    const agencyCode = (settings.features?.agencies !== false && data.agencyCode) || undefined
    const flags = await applicationFlags({ agencyCode, bio: data.bio, dob: data.dob })
    // Check the referral code now, while she can still fix a typo. It is only
    // bound to her account if and when the application is approved.
    const referrer = await validateCode(data.referralCode, req.user._id)
    if (referrer) flags.push('Applied with a referral code')
    let app = await HostApplication.create({ ...data, agencyCode, referralCode: referrer ? data.referralCode : undefined, user: req.user._id, flags, status: 'pending' })

    toAdmins('application:new', { id: String(app._id) })
    if (settings.hostApply.autoApprove) app = await approveApplication(app, 'Auto-approve')
    res.status(201).json({ application: appOut(app) })
  }),
)

hostRoutes.get(
  '/application',
  ah(async (req, res) => {
    const app = await HostApplication.findOne({ user: req.user._id }).sort({ createdAt: -1 })
    res.json({ application: appOut(app) || null, isHost: !!req.user.host?.approved })
  }),
)

// Everything below is the approved host's own center.
hostRoutes.use(requireHost)
hostRoutes.use(hostTargetRoutes) // /targets, /targets/:id/claim
hostRoutes.use(hostUserRoutes) // /users — browse users by code (no names)
hostRoutes.use('/dash', dashRoutes) // Host Dashboard sections

// ---- Host center --------------------------------------------------------------

// The host sees her own agency's cut (taken from her share); what REBU pays the agency doesn't affect her.
const agencyOut = a => a && { id: String(a._id), name: a.name, code: a.code, cut: a.cut ?? getConfig().economy.agencyCut }

hostRoutes.get(
  '/me',
  ah(async (req, res) => {
    const u = req.user
    const { hostLevels } = getConfig()
    const level = hostLevel(u.host)
    // Keep the stored level (used by toPublic) in step with gift coins.
    if (!u.host.levelOverride && u.host.level !== level) {
      await User.updateOne({ _id: u._id }, { $set: { 'host.level': level } })
      u.host.level = level
    }
    const minutes = u.host.callMinutes || 0
    const gifts = u.host.giftCoins || 0
    const nextL = hostLevels.find(l => l.level > level)
    const curL = hostLevels.find(l => l.level === level) || hostLevels[0]

    const since = istDayStart(0)
    const [rows, balance, agency] = await Promise.all([
      Earning.aggregate([
        { $match: { host: u._id, createdAt: { $gte: since }, status: { $ne: 'reversed' } } },
        {
          $group: {
            _id: '$source',
            net: { $sum: '$net' },
            minutes: { $sum: { $ifNull: ['$minutes', 0] } },
            // A call may bill in several rows; count distinct calls by ref.
            refs: { $addToSet: { $ifNull: ['$ref.id', '$_id'] } },
          },
        },
      ]),
      hostBalance(u._id),
      u.host.agencyId ? Agency.findById(u.host.agencyId) : null,
    ])
    const bySource = Object.fromEntries(rows.map(r => [r._id, round2(r.net)]))
    // Today's time live (a live that started before midnight counts from midnight).
    const lives = await Live.find({ owner: u._id, $or: [{ status: 'live' }, { endedAt: { $gte: since } }] }, { startedAt: 1, endedAt: 1 }).lean()
    const liveMinutes = Math.floor(
      lives.reduce((n, l) => n + Math.max(0, ((l.endedAt ? l.endedAt.getTime() : Date.now()) - Math.max(l.startedAt.getTime(), since.getTime())) / 1000), 0) / 60,
    )
    const calls = rows.filter(r => r._id === 'video' || r._id === 'voice')

    res.json({
      host: { ...u.host.toObject(), level },
      name: u.host.displayName || u.name,
      agency: agencyOut(agency),
      level,
      levels: hostLevels.map(l => ({ ...l, reached: l.level <= level, current: l.level === level })),
      category: hostCategoryOf(level),
      categories: getConfig().hostCategories,
      maxRate: curL.maxRate,
      next: nextL
        ? {
            level: nextL.level,
            giftCoins: nextL.giftCoins,
            remaining: Math.max(0, nextL.giftCoins - gifts),
            progress: Math.min(1, Math.max(0, (gifts - curL.giftCoins) / Math.max(1, nextL.giftCoins - curL.giftCoins))),
            maxRate: nextL.maxRate,
            category: hostCategoryOf(nextL.level),
          }
        : null,
      giftCoins: gifts,
      callMinutes: minutes,
      balance,
      today: {
        net: round2(rows.reduce((n, r) => n + r.net, 0)),
        bySource,
        calls: calls.reduce((n, r) => n + r.refs.length, 0),
        callMinutes: calls.reduce((n, r) => n + r.minutes, 0),
        liveMinutes,
      },
    })
  }),
)

hostRoutes.patch(
  '/me',
  ah(async (req, res) => {
    const patch = parse(
      z.object({
        online: z.boolean().optional(), // older apps: one switch for both call types
        available: z.object({ video: z.boolean().optional(), voice: z.boolean().optional() }).optional(),
        rates: z.object({ video: z.number().int().optional(), voice: z.number().int().optional() }).optional(),
        bio: z.string().trim().max(300).optional(),
        languages: z.array(z.string().trim().min(2).max(20)).min(1).max(6).optional(),
      }),
      req.body,
    )
    const h = req.user.host
    if (patch.rates) {
      checkRates(patch.rates, hostLevel(h))
      if (patch.rates.video !== undefined) h.rates.video = patch.rates.video
      if (patch.rates.voice !== undefined) h.rates.voice = patch.rates.voice
    }
    // online is always "available for at least one call type".
    if (patch.online !== undefined) h.available = { video: patch.online && !h.adminOff?.video, voice: patch.online && !h.adminOff?.voice }
    if (patch.available) {
      for (const t of ['video', 'voice']) {
        if (patch.available[t] && h.adminOff?.[t]) {
          throw new ApiError(403, 'disabled_by_admin', `${t === 'video' ? 'Video' : 'Audio'} calls were turned off for your account by REBU.${h.adminOffReason ? ` Reason: ${h.adminOffReason}` : ''}`)
        }
      }
      const cur = { video: h.online && h.available?.video !== false, voice: h.online && h.available?.voice !== false }
      h.available = { ...cur, ...patch.available }
    }
    if (patch.online !== undefined || patch.available) h.online = !!(h.available.video || h.available.voice)
    let profileEdit = null
    if (patch.bio !== undefined) profileEdit = await submitProfileEdit(req.user, { bio: patch.bio })
    if (patch.languages) h.languages = patch.languages
    await req.user.save()
    toAdmins('user:updated', { id: String(req.user._id) })
    res.json({ host: h.toObject(), user: req.user.toPublic(), profileEdit })
  }),
)

// ---- Agency -------------------------------------------------------------------

hostRoutes.post(
  '/agency',
  ah(async (req, res) => {
    if (getConfig().settings.features?.agencies === false) throw forbidden('Agencies are turned off right now.')
    const { code } = parse(z.object({ code: z.string().trim().min(2).max(20) }), req.body)
    const agency = await activeAgency(code)
    if (!agency) throw badRequest('That agency code isn’t valid.')
    if (req.user.host.agencyId?.equals(agency._id)) throw conflict('You are already with this agency.')
    if (req.user.host.agencyId) throw conflict('Leave your current agency first.')
    req.user.host.agencyId = agency._id
    req.user.host.agencyJoinedAt = new Date()
    await req.user.save()
    res.json({ agency: agencyOut(agency) })
  }),
)

hostRoutes.delete(
  '/agency',
  ah(async (req, res) => {
    req.user.host.agencyId = null
    await req.user.save()
    res.json({ agency: null })
  }),
)

// ---- Earnings -----------------------------------------------------------------

const RANGES = { today: 0, '7d': 6, week: 6, '30d': 29, month: 29, all: null }
const rangeStart = r => (RANGES[r] === null ? null : istDayStart(RANGES[r]))

const earningOut = e => ({
  id: String(e._id),
  source: e.source,
  from: e.from ? String(e.from) : null,
  fromName: e.fromName || (e.source === 'bonus' ? 'REBU' : null),
  coins: e.coins,
  gross: e.gross,
  commission: e.commission,
  commissionPct: e.commissionPct,
  agency: e.agency,
  net: e.net,
  minutes: e.minutes,
  detail: e.detail,
  status: e.status,
  createdAt: e.createdAt,
  ts: new Date(e.createdAt).getTime(),
})

hostRoutes.get(
  '/earnings',
  ah(async (req, res) => {
    const f = parse(
      z.object({ range: z.enum(Object.keys(RANGES)).default('7d'), source: z.enum(SOURCES).optional() }),
      req.query,
    )
    const p = paging(req.query)
    const q = { host: req.user._id }
    const since = rangeStart(f.range)
    if (since) q.createdAt = { $gte: since }
    const listQ = f.source ? { ...q, source: f.source } : q

    const [items, total, rows] = await Promise.all([
      Earning.find(listQ).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
      Earning.countDocuments(listQ),
      // Summary covers the whole range (all sources) so the breakdown stays put while filtering.
      Earning.aggregate([
        { $match: { ...q, status: { $ne: 'reversed' } } },
        {
          $group: {
            _id: '$source',
            gross: { $sum: '$gross' },
            commission: { $sum: '$commission' },
            agency: { $sum: '$agency' },
            net: { $sum: '$net' },
            count: { $sum: 1 },
            qty: { $sum: { $ifNull: ['$minutes', { $cond: [{ $eq: ['$source', 'chat'] }, 1, 0] }] } },
          },
        },
      ]),
    ])
    const sum = k => round2(rows.reduce((n, r) => n + r[k], 0))
    const summary = {
      gross: sum('gross'),
      commission: sum('commission'),
      agency: sum('agency'),
      net: sum('net'),
      bySource: Object.fromEntries(rows.map(r => [r._id, { net: round2(r.net), count: r.count, qty: r.qty }])),
    }
    res.json({ range: f.range, summary, ...paged(items.map(earningOut), total, p) })
  }),
)

hostRoutes.get(
  '/earnings/daily',
  ah(async (req, res) => {
    const { days } = parse(z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }), req.query)
    const rows = await Earning.aggregate([
      { $match: { host: req.user._id, createdAt: { $gte: istDayStart(days - 1) }, status: { $ne: 'reversed' } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:30' } },
          net: { $sum: '$net' },
          count: { $sum: 1 },
        },
      },
    ])
    const byDay = Object.fromEntries(rows.map(r => [r._id, r]))
    const out = Array.from({ length: days }, (_, i) => {
      const date = istDayKey(istDayStart(days - 1 - i))
      return { date, ago: days - 1 - i, net: round2(byDay[date]?.net || 0), count: byDay[date]?.count || 0 }
    })
    res.json({ days: out })
  }),
)

hostRoutes.post(
  '/earnings/:id/report',
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(500) }), req.body)
    if (!mongoose.isValidObjectId(req.params.id)) throw notFound('Earning')
    const out = await withTxn(async s => {
      // settled → review is the lock: a second report finds nothing to update.
      const e = await Earning.findOneAndUpdate(
        { _id: req.params.id, host: req.user._id, status: 'settled' },
        { status: 'review' },
        { returnDocument: 'after', session: s },
      )
      if (!e) {
        const cur = await Earning.findOne({ _id: req.params.id, host: req.user._id }).session(s)
        if (!cur) throw notFound('Earning')
        throw conflict(cur.status === 'review' ? 'You already reported this earning.' : 'This earning can’t be reported.')
      }
      if (await Dispute.exists({ earning: e._id, status: 'open' }).session(s)) throw conflict('You already reported this earning.')
      const [d] = await Dispute.create([{ host: req.user._id, earning: e._id, reason }], { session: s })
      return { earning: e, dispute: d }
    })
    toAdmins('dispute:new', { id: String(out.dispute._id) })
    res.status(201).json({ earning: earningOut(out.earning), dispute: out.dispute })
  }),
)

// ---- Payout methods -----------------------------------------------------------

const holderName = u => u.host.displayName || u.name

const methodOut = m => ({
  id: String(m._id),
  kind: m.kind,
  holder: m.holder,
  label: m.label,
  detail: m.kind === 'upi' ? 'Usually instant' : `IFSC ${m.ifsc}`,
  upi: m.upi,
  account: maskAccount(m.account),
  ifsc: m.ifsc,
  createdAt: m.createdAt,
})

// The saved accounts, which now come from verified KYC and are read-only here.
hostRoutes.get(
  '/payout-methods',
  ah(async (req, res) => {
    const [items, k] = await Promise.all([
      PayoutMethod.find({ host: req.user._id }).sort({ createdAt: 1 }),
      HostKyc.findOne({ host: req.user._id }, { status: 1, reason: 1 }),
    ])
    res.json({ items: items.map(methodOut), holder: holderName(req.user), kyc: { status: k?.status || 'none', reason: k?.reason || '' } })
  }),
)

// ---- KYC: Aadhaar and the account she is paid into ----------------------------

hostRoutes.get(
  '/kyc',
  ah(async (req, res) => {
    const k = await HostKyc.findOne({ host: req.user._id })
    res.json({ kyc: kycOut(k), holder: holderName(req.user) })
  }),
)

const kycSchema = z.object({
  aadhaarName: z.string().trim().min(2, 'Enter the name on your Aadhaar card').max(80),
  aadhaarNumber: z.string().trim().regex(/^\d{12}$/, 'Aadhaar number must be 12 digits'),
  aadhaarFront: z.string().trim().url('Upload the front of your Aadhaar card'),
  aadhaarBack: z.string().trim().url('Upload the back of your Aadhaar card'),
  ...bankFields,
  passbook: z.string().trim().url().optional(),
  upi: upiField.optional().or(z.literal('')),
})

hostRoutes.post(
  '/kyc',
  ah(async (req, res) => {
    const b = parse(kycSchema, req.body)
    const host = req.user._id
    const k = await HostKyc.findOne({ host })
    if (k?.status === 'pending') throw conflict('Your details are already being checked.')
    if (k?.status === 'verified') throw conflict('Your details are verified. Contact support to change them.')
    const doc = await HostKyc.findOneAndUpdate(
      { host },
      {
        host,
        aadhaar: { name: b.aadhaarName, number: b.aadhaarNumber, last4: b.aadhaarNumber.slice(-4), front: b.aadhaarFront, back: b.aadhaarBack },
        bank: { holder: b.holder, account: b.account, last4: b.account.slice(-4), ifsc: b.ifsc, bankName: b.bankName, branch: b.branch, passbook: b.passbook },
        upi: b.upi || '',
        status: 'pending',
        reason: '',
        submittedAt: new Date(),
        $unset: { reviewedBy: 1, reviewedAt: 1 },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    )
    toAdmins('kyc:new', { host: String(host) })
    res.status(201).json({ kyc: kycOut(doc) })
  }),
)

// ---- Withdrawals --------------------------------------------------------------

const withdrawalOut = w => ({
  id: String(w._id),
  amount: w.amount,
  tds: w.tds ?? 0,
  tdsPct: w.tdsPct ?? 0,
  transferFee: w.transferFee ?? 0,
  transferFeePct: w.transferFeePct ?? 0,
  fee: w.fee,
  net: w.net,
  // Picked by hand: a new document also holds the full account number.
  method: { methodId: w.method?.methodId, kind: w.method?.kind, label: w.method?.label, holder: w.method?.holder, upi: w.method?.upi, account: w.method?.account, ifsc: w.method?.ifsc },
  status: w.status,
  utr: w.utr,
  note: w.note,
  createdAt: w.createdAt,
  ts: new Date(w.createdAt).getTime(),
  paidAt: w.paidAt,
  rejectedAt: w.rejectedAt,
  approvedAt: w.approvedAt,
  eta: w.eta?.text ? { text: w.eta.text, by: w.eta.by } : null,
  receipt: w.receipt?.status ? { status: w.receipt.status, note: w.receipt.note || '', at: w.receipt.at } : null,
  canConfirm: canConfirm(w),
})

/** Approved with a promised time (older withdrawals aren't asked about) and not yet confirmed as received. */
const canConfirm = w => ['processing', 'paid'].includes(w.status) && !!w.eta?.text && w.receipt?.status !== 'received'

/** Today's (IST) requests; rejected ones don't count. */
async function withdrawnToday(hostId, session) {
  const [t] = await Withdrawal.aggregate([
    { $match: { host: oid(hostId), status: { $ne: 'rejected' }, createdAt: { $gte: istDayStart(0) } } },
    { $group: { _id: null, sum: { $sum: '$amount' }, count: { $sum: 1 } } },
  ]).session(session || null)
  return { sum: t?.sum || 0, count: t?.count || 0 }
}

async function withdrawLimits(hostId) {
  const { economy, withdrawal } = getConfig()
  const t = await withdrawnToday(hostId)
  return {
    minWithdraw: economy.minWithdraw,
    maxPerDay: withdrawal.maxPerDay,
    usedToday: t.count,
    leftToday: withdrawal.maxPerDay ? Math.max(0, withdrawal.maxPerDay - t.count) : null, // null = no limit
    maxAmountPerDay: economy.maxWithdrawPerDay,
    amountLeftToday: round2(Math.max(0, economy.maxWithdrawPerDay - t.sum)),
  }
}

hostRoutes.post(
  '/withdrawals',
  ah(async (req, res) => {
    const { amount: raw, methodId } = parse(
      z.object({ amount: z.number().positive(), methodId: z.string().refine(mongoose.isValidObjectId, 'Invalid account') }),
      req.body,
    )
    const amount = round2(raw)
    const { economy, withdrawal: rules } = getConfig()
    const hostId = req.user._id
    const kyc = await HostKyc.findOne({ host: hostId }, { status: 1 })
    if (kyc?.status !== 'verified') {
      throw new ApiError(400, 'kyc_required', 'Complete your KYC verification before withdrawing.')
    }
    if (amount < economy.minWithdraw) throw badRequest(`The minimum withdrawal is ₹${economy.minWithdraw}.`)
    const m = await PayoutMethod.findOne({ _id: methodId, host: hostId })
    if (!m) throw notFound('Payout account')

    const w = await withTxn(async s => {
      // Touch the host's user doc first: concurrent withdrawals then hit a write
      // conflict and retry, so each one sees the others before checking balance.
      await User.updateOne({ _id: hostId }, { $currentDate: { updatedAt: true } }, { session: s, timestamps: false })
      const bal = await hostBalance(hostId)
      if (amount > bal.available) throw badRequest('Amount is more than your available balance.', { available: bal.available })
      const { sum: today, count } = await withdrawnToday(hostId, s)
      if (rules.maxPerDay && count >= rules.maxPerDay) {
        throw badRequest(`You can make up to ${rules.maxPerDay} withdrawal${rules.maxPerDay === 1 ? '' : 's'} a day. Try again tomorrow.`)
      }
      if (today + amount > economy.maxWithdrawPerDay) {
        throw badRequest(`You can withdraw up to ₹${economy.maxWithdrawPerDay} a day.`, { left: round2(Math.max(0, economy.maxWithdrawPerDay - today)) })
      }
      const tdsPct = Number(economy.tdsPct ?? 0)
      const transferFeePct = Number(economy.transferFeePct ?? economy.withdrawFee ?? 0)
      const tds = round2((amount * tdsPct) / 100)
      const transferFee = round2((amount * transferFeePct) / 100)
      const fee = round2(tds + transferFee)
      const net = round2(amount - fee)
      if (net <= 0) throw badRequest('Deductions exceed the withdrawal amount.')
      const [doc] = await Withdrawal.create(
        [
          {
            host: hostId,
            amount,
            tds,
            tdsPct,
            transferFee,
            transferFeePct,
            fee,
            net,
            method: { methodId: m._id, kind: m.kind, label: m.label, holder: m.holder, upi: m.upi, account: maskAccount(m.account), accountFull: m.account, ifsc: m.ifsc },
          },
        ],
        { session: s },
      )
      return doc
    })
    toAdmins('withdrawal:new', { id: String(w._id) })
    res.status(201).json({ withdrawal: withdrawalOut(w), balance: await hostBalance(hostId), limits: await withdrawLimits(hostId) })
  }),
)

// "Did the money arrive?" Received closes the withdrawal; not received goes back to finance.
hostRoutes.post(
  '/withdrawals/:id/receipt',
  ah(async (req, res) => {
    const { received, note } = parse(z.object({ received: z.boolean(), note: z.string().trim().max(300).default('') }), req.body)
    if (!mongoose.isValidObjectId(req.params.id)) throw notFound('Withdrawal')
    const mine = { _id: req.params.id, host: req.user._id }
    const now = new Date()
    const receipt = { status: received ? 'received' : 'not_received', note, at: now }
    const open = {
      ...mine,
      status: { $in: ['processing', 'paid'] },
      'eta.text': { $exists: true },
      'receipt.status': received ? { $ne: 'received' } : { $exists: false },
    }
    const w = await Withdrawal.findOneAndUpdate(
      open,
      // Received is the proof of payment, so it also settles one finance never marked paid.
      [
        {
          $set: {
            receipt: { $literal: receipt },
            receiptLog: { $concatArrays: [{ $ifNull: ['$receiptLog', []] }, [{ $literal: receipt }]] },
            ...(received ? { status: 'paid', paidAt: { $ifNull: ['$paidAt', now] } } : {}),
            updatedAt: now,
          },
        },
      ],
      { returnDocument: 'after', updatePipeline: true },
    ).lean()
    if (!w) {
      const cur = await Withdrawal.findOne(mine).lean()
      if (!cur) throw notFound('Withdrawal')
      if (cur.receipt?.status === 'received') throw conflict('You already confirmed this payment.')
      if (cur.receipt?.status) throw conflict('You already reported this. The team is checking it.')
      throw conflict('This withdrawal isn’t waiting for your confirmation.')
    }
    toAdmins('withdrawal:receipt', { id: String(w._id), status: receipt.status })
    toUser(req.user._id, 'withdrawal:update', { id: String(w._id), status: w.status })
    res.json({ withdrawal: withdrawalOut(w), balance: await hostBalance(req.user._id) })
  }),
)

// Money REBU added or took off the host's balance by hand: bonuses and
// adjustments. They aren't earnings from a user, so the transaction history
// leaves them out and they are shown here, beside the withdrawals.
const ADJUST_Q = host => ({ host, $or: [{ source: 'bonus' }, { net: { $lt: 0 } }] })

/** Shaped like a withdrawal so the Withdrawals screen can list them together. */
const adjustmentOut = e => ({
  id: String(e._id),
  kind: 'adjustment',
  amount: Math.round((e.net || 0) * 100) / 100,
  title: e.net < 0 ? 'Deducted by REBU' : e.source === 'bonus' ? 'Bonus from REBU' : 'Added by REBU',
  detail: e.detail || '',
  coins: e.coins || 0,
  status: e.status === 'reversed' ? 'reversed' : 'completed',
  createdAt: e.createdAt,
  ts: new Date(e.createdAt).getTime(),
})

hostRoutes.get(
  '/withdrawals',
  ah(async (req, res) => {
    const p = paging(req.query)
    const f = parse(z.object({ kind: z.enum(['withdrawals', 'adjustments']).default('withdrawals') }), req.query)
    const [balance, limits] = await Promise.all([hostBalance(req.user._id), withdrawLimits(req.user._id)])
    if (f.kind === 'adjustments') {
      const q = ADJUST_Q(req.user._id)
      const [items, total] = await Promise.all([
        Earning.find(q).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
        Earning.countDocuments(q),
      ])
      return res.json({ balance, limits, ...paged(items.map(adjustmentOut), total, p) })
    }
    const q = { host: req.user._id }
    const [items, total] = await Promise.all([
      Withdrawal.find(q).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
      Withdrawal.countDocuments(q),
    ])
    res.json({ balance, limits, ...paged(items.map(withdrawalOut), total, p) })
  }),
)
