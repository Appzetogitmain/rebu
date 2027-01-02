// Invite & refer. Every account has a sharable code; whoever signs up with it
// belongs to that referrer for good. The referrer is paid twice:
//
//   1. a one-off ₹ bonus when the person she invited is approved as a host
//   2. a share of everything that host earns afterwards
//
// The share is taken from the referred host's own share (config.referral
// .earningPct), the same way an agency cut is — REBU's commission is untouched.
// A referrer who is a host is paid in ₹ she can withdraw; a referrer who is
// not a host is paid the same value in coins.
import { User } from '../users/user.model.js'
import { Earning } from '../earnings/earnings.models.js'
import { getConfig } from '../config/config.service.js'
import { badRequest } from '../../core/errors.js'

const round2 = n => Math.round(n * 100) / 100
const DAY = 864e5

/** The code an account shares. Same shape as the Host ID: the last 6 of the id. */
export const codeFor = id => String(id).slice(-6).toUpperCase()

/**
 * Give this account its own referral code, if it hasn't one yet. The Host ID
 * form can collide (it is only part of the id), so a taken code falls back to
 * a longer slice — the code is stored either way, never recomputed.
 */
export async function ensureCode(user, session) {
  if (user.referral?.code) return user.referral.code
  const id = String(user._id)
  for (const len of [6, 8, 10, 12]) {
    const code = id.slice(-len).toUpperCase()
    const taken = await User.exists({ 'referral.code': code, _id: { $ne: user._id } }).session(session || null)
    if (!taken) {
      user.referral = { ...(user.referral?.toObject?.() ?? user.referral ?? {}), code }
      return code
    }
  }
  return null
}

/** Find whoever owns this code. Returns null for blank, unknown or self. */
export async function resolveCode(code, selfId = null, session = null) {
  const c = String(code || '').trim().toUpperCase()
  if (!c) return null
  const q = User.findOne({ 'referral.code': c }, { _id: 1, status: 1, 'host.approved': 1, referral: 1 })
  const ref = await q.session(session).lean()
  if (!ref) return null
  if (selfId && String(ref._id) === String(selfId)) return null
  return ref
}

/**
 * Check a code typed into a signup or application form. Unknown codes are
 * rejected outright rather than silently dropped, so nobody believes they
 * credited a friend when they didn't.
 */
export async function validateCode(code, selfId = null) {
  const c = String(code || '').trim().toUpperCase()
  if (!c) return null
  const ref = await resolveCode(c, selfId)
  if (!ref) throw badRequest('That referral code doesn’t belong to anyone. Check it, or leave it empty.')
  if (ref.status !== 'active') throw badRequest('That referral code can’t be used right now.')
  return ref
}

/** ₹ already paid out on this referral pair, to enforce config.referral.maxPerReferral. */
async function paidSoFar(referrerId, hostId, session) {
  const [row] = await Earning.aggregate([
    { $match: { host: referrerId, source: 'referral', from: hostId, status: { $ne: 'reversed' } } },
    { $group: { _id: null, total: { $sum: '$gross' } } },
  ]).session(session || null)
  return round2(row?.total || 0)
}

/** What a referrer may still be paid for this host, given the cap. 0 = nothing left. */
async function headroom(referrerId, hostId, session) {
  const { referral } = getConfig()
  if (!referral.maxPerReferral) return Infinity
  return Math.max(0, round2(referral.maxPerReferral - (await paidSoFar(referrerId, hostId, session))))
}

/**
 * The % to take off this host's share right now, or 0. Returns 0 while the
 * host is below the minimum-earnings threshold, once the window has closed,
 * or when the cap for this pair is used up.
 */
export async function activePctFor(host, session) {
  const { referral } = getConfig()
  if (!referral.enabled || referral.earningPct <= 0) return 0
  const referrerId = host?.referral?.referredBy
  if (!referrerId) return 0
  if (referral.earningDays > 0) {
    const since = host.referral.referredAt || host.host?.approvedAt
    if (since && Date.now() - new Date(since).getTime() > referral.earningDays * DAY) return 0
  }
  if (referral.minHostEarnings > 0) {
    const [row] = await Earning.aggregate([
      { $match: { host: host._id, source: { $ne: 'referral' }, status: { $ne: 'reversed' } } },
      { $group: { _id: null, total: { $sum: '$gross' } } },
    ]).session(session || null)
    if (round2(row?.total || 0) < referral.minHostEarnings) return 0
  }
  if (!(await headroom(referrerId, host._id, session))) return 0
  return referral.earningPct
}

/**
 * Pay a referrer `amount` ₹. A host referrer gets an Earning she can withdraw;
 * anyone else gets the same value in coins. Returns what was paid.
 * `creditCoins` is passed in to keep this module free of a circular import.
 */
export async function payReferrer({ referrerId, amount, hostId, hostName, kind, ref, creditCoins }, session) {
  const { economy } = getConfig()
  const left = await headroom(referrerId, hostId, session)
  const pay = round2(Math.min(amount, left))
  if (pay <= 0) return null
  const referrer = await User.findById(referrerId, { 'host.approved': 1, status: 1 }).session(session).lean()
  if (!referrer || referrer.status !== 'active') return null

  const detail = kind === 'signup' ? `Referral bonus · ${hostName || 'a new host'} became a host` : `Referral share · ${hostName || 'a host you invited'}`

  if (referrer.host?.approved) {
    // Paid straight through: REBU takes no commission on a referral payment and
    // no agency shares it, so gross and net are the same number.
    // The parent earning's `ref` is carried over on purpose: when an admin
    // refunds a call, the reversal matches every Earning on that ref, so the
    // referrer's cut is reversed with it and the ledger stays balanced.
    const [e] = await Earning.create(
      [{ host: referrerId, source: 'referral', from: hostId, fromName: hostName, coins: 0, gross: pay, commission: 0, commissionPct: 0, agency: 0, agencyBonus: 0, referral: 0, net: pay, detail, ref: ref || { kind: 'referral', id: hostId } }],
      { session },
    )
    return { kind: 'earning', amount: pay, id: e._id }
  }
  // Not a host: the same value in coins, so the money still reaches her.
  const coins = Math.floor(pay / (economy.coinInr || 1))
  if (coins <= 0) return null
  await creditCoins(referrerId, coins, { type: 'referral_bonus', title: detail, ref: { kind: 'referral', id: hostId } }, session)
  return { kind: 'coins', amount: pay, coins }
}
