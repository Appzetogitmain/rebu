// The only code that moves coins or rupees. Everything else calls these, so
// balances can't drift: coin balances change with an atomic conditional
// update, and every change writes a ledger row in the same transaction.
import mongoose from 'mongoose'
import { User } from '../users/user.model.js'
import { CoinTxn } from './wallet.models.js'
import { Earning, Withdrawal } from '../earnings/earnings.models.js'
import { Agency } from '../hosts/hosts.models.js'
import { getConfig } from '../config/config.service.js'
import { insufficientCoins, notFound } from '../../core/errors.js'
import { activePctFor, payReferrer } from '../hosts/referral.service.js'

const round2 = n => Math.round(n * 100) / 100

/** Run fn(session) inside a transaction; joins an outer session if given. */
export async function withTxn(fn, session) {
  if (session) return fn(session)
  const s = await mongoose.startSession()
  try {
    let out
    await s.withTransaction(async () => {
      out = await fn(s)
    })
    return out
  } finally {
    await s.endSession()
  }
}

/** Take coins from a user; throws 402 insufficient_coins if they can't pay. */
export async function debitCoins(userId, coins, { type, title, ref, meta } = {}, session) {
  if (!(coins > 0)) throw new Error('debitCoins needs a positive amount')
  return withTxn(async s => {
    const u = await User.findOneAndUpdate(
      { _id: userId, coins: { $gte: coins } },
      { $inc: { coins: -coins } },
      { returnDocument: 'after', session: s, projection: { coins: 1 } },
    )
    if (!u) {
      const cur = await User.findById(userId, { coins: 1 }).session(s)
      if (!cur) throw notFound('User')
      throw insufficientCoins(coins, cur.coins)
    }
    await CoinTxn.create([{ user: userId, type, coins: -coins, balance: u.coins, title, ref, meta }], { session: s })
    return u.coins
  }, session)
}

/** Give coins to a user (purchases, refunds, bonuses, admin adjustments). */
export async function creditCoins(userId, coins, { type, title, ref, meta } = {}, session) {
  if (!(coins > 0)) throw new Error('creditCoins needs a positive amount')
  return withTxn(async s => {
    const u = await User.findByIdAndUpdate(userId, { $inc: { coins } }, { returnDocument: 'after', session: s, projection: { coins: 1 } })
    if (!u) throw notFound('User')
    await CoinTxn.create([{ user: userId, type, coins, balance: u.coins, title, ref, meta }], { session: s })
    return u.coins
  }, session)
}

/**
 * gross → REBU commission → host share → agency cut → host net, in ₹.
 * Higher host levels get a commission discount (config.hostLevels).
 * agency: the host's agency { cut, companyPct, status } or null. Each agency
 * has two commissions: `cut` % of the host's share (taken from the host) and
 * `companyPct` % of gross that REBU pays from its own commission
 * (`agencyBonus`, never more than REBU's commission). Suspended agencies get
 * nothing while suspended.
 */
export function splitEarning({ source, coins, agency = null, level = 1, commissionPct = null, referralPct = 0 }) {
  const { economy, hostLevels } = getConfig()
  const discount = hostLevels.find(l => l.level === level)?.commissionDiscount || 0
  // An admin can set one host's commission (Admin → Hosts); it replaces the normal rate for paid earnings.
  const custom = source !== 'bonus' && typeof commissionPct === 'number' ? commissionPct : null
  const pct = custom ?? Math.max(0, (economy.commission[source] ?? 0) - (source === 'bonus' ? 0 : discount))
  const gross = round2(coins * economy.coinInr)
  const commission = round2((gross * pct) / 100)
  const share = gross - commission
  // REBU-funded bonuses are the host's alone; agencies share only user-paid earnings.
  const paysAgency = agency && agency.status !== 'suspended' && source !== 'bonus'
  const cut = paysAgency ? round2((share * (agency.cut ?? economy.agencyCut)) / 100) : 0
  const agencyBonus = paysAgency ? Math.min(commission, round2((gross * (agency.companyPct || 0)) / 100)) : 0
  // The referral share comes out of the host's own share, like the agency cut,
  // and never applies to REBU-funded bonuses or to a referral payment itself.
  const paysReferrer = referralPct > 0 && source !== 'bonus' && source !== 'referral'
  const referral = paysReferrer ? round2((share * referralPct) / 100) : 0
  // Never let the two cuts together take more than the host's share.
  const takeable = Math.min(round2(cut + referral), share)
  const referralPaid = round2(Math.min(referral, Math.max(0, takeable - cut)))
  return { gross, commission, commissionPct: pct, agency: cut, agencyBonus, referral: referralPaid, net: round2(share - cut - referralPaid) }
}

/** Credit a host for something a user paid for (or a bonus). */
export async function recordEarning(hostId, { source, coins, from, fromName, minutes, detail, ref }, session) {
  return withTxn(async s => {
    const host = await User.findById(hostId, { host: 1, name: 1, referral: 1 }).session(s)
    if (!host?.host?.approved) throw notFound('Host')
    const level = host.host.levelOverride || host.host.level
    const agency = host.host.agencyId ? await Agency.findById(host.host.agencyId, { cut: 1, companyPct: 1, status: 1 }).session(s).lean() : null
    // A referral payment must never itself be shared with a referrer, or the
    // chain would pay itself in a loop; splitEarning ignores those sources too.
    const referralPct = source === 'bonus' || source === 'referral' ? 0 : await activePctFor(host, s)
    const split = splitEarning({ source, coins, agency, level, commissionPct: host.host.commissionPct ?? null, referralPct })
    const [e] = await Earning.create(
      [{ host: hostId, source, coins, from, fromName, minutes, detail, ref, agencyId: host.host.agencyId, referredBy: host.referral?.referredBy || null, ...split }],
      { session: s },
    )
    // Hand the cut straight to the referrer, in the same transaction: the host's
    // share and the referrer's payment are written together or not at all.
    if (split.referral > 0 && host.referral?.referredBy) {
      await payReferrer(
        { referrerId: host.referral.referredBy, amount: split.referral, hostId: host._id, hostName: host.host.displayName || host.name, kind: 'share', ref, creditCoins },
        s,
      )
    }
    return e
  }, session)
}

/** Admin ₹ correction to a host's earnings (positive or negative). */
export async function adjustEarnings(hostId, amount, detail, session) {
  return withTxn(async s => {
    const [e] = await Earning.create(
      [{ host: hostId, source: 'bonus', coins: 0, gross: amount, commission: 0, commissionPct: 0, agency: 0, net: round2(amount), detail }],
      { session: s },
    )
    return e
  }, session)
}

/**
 * User pays coins and the host earns, atomically (calls, chat, gifts, tickets).
 * Returns { balance, earning }.
 */
export async function chargeUserPayHost({ userId, hostId, coins, source, txnType, title, ref, minutes, detail, fromName, meta }, session) {
  return withTxn(async s => {
    const balance = await debitCoins(userId, coins, { type: txnType || source, title, ref, meta }, s)
    const earning = await recordEarning(hostId, { source, coins, from: userId, fromName, minutes, detail, ref }, s)
    return { balance, earning }
  }, session)
}

/** Host balances derived from the ledger, so they can't drift. */
export async function hostBalance(hostId, session) {
  const id = new mongoose.Types.ObjectId(String(hostId))
  const [earn] = await Earning.aggregate([
    { $match: { host: id, status: { $ne: 'reversed' } } },
    {
      $group: {
        _id: null,
        lifetime: { $sum: '$net' },
        onHold: { $sum: { $cond: [{ $eq: ['$status', 'review'] }, '$net', 0] } },
      },
    },
  ]).session(session || null)
  const [wd] = await Withdrawal.aggregate([
    { $match: { host: id, status: { $ne: 'rejected' } } },
    {
      $group: {
        _id: null,
        withdrawn: { $sum: '$amount' },
        paidOut: { $sum: { $cond: [{ $eq: ['$status', 'paid'] }, '$amount', 0] } },
        pending: { $sum: { $cond: [{ $in: ['$status', ['requested', 'processing']] }, '$amount', 0] } },
      },
    },
  ]).session(session || null)
  const lifetime = round2(earn?.lifetime || 0)
  const onHold = round2(earn?.onHold || 0)
  const withdrawn = round2(wd?.withdrawn || 0)
  return {
    lifetime,
    onHold,
    // `withdrawn` is everything reserved for payout (paid + still being paid);
    // `paidOut` is only what actually reached the host's bank/UPI.
    withdrawn,
    paidOut: round2(wd?.paidOut || 0),
    pendingPayout: round2(wd?.pending || 0),
    available: Math.max(0, round2(lifetime - onHold - withdrawn)),
  }
}

/** Host level from lifetime gift coins received (unless an admin overrode it). */
export function levelForGifts(giftCoins) {
  const { hostLevels } = getConfig()
  return hostLevels.filter(l => giftCoins >= l.giftCoins).pop()?.level || 1
}
