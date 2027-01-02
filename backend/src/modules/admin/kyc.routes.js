// Host KYC review. An admin checks the Aadhaar card against the bank account,
// then verifies or rejects it. After verifying, the payout accounts belong to
// the panel: the host can see them but only an admin can change them.
import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { ah, paged, paging, parse } from '../../core/http.js'
import { conflict, notFound } from '../../core/errors.js'
import { requireAdmin } from '../../core/auth.js'
import { toAdmins, toUser } from '../../core/realtime.js'
import { Admin } from '../admins/admin.model.js'
import { audit } from '../audit/audit.model.js'
import { User } from '../users/user.model.js'
import { HostKyc } from '../hosts/hosts.models.js'
import { Withdrawal } from '../earnings/earnings.models.js'
import { bankFields, kycOut, syncPayoutMethods, upiField } from '../hosts/kyc.service.js'
import { notify } from '../notifications/notifications.js'
import { withTxn } from '../wallet/economy.service.js'
import { rx, who, whoMap, withId } from './admin.util.js'

export const kycAdmin = Router()
kycAdmin.use(requireAdmin(Admin, 'kyc'))

const STATUSES = ['pending', 'verified', 'rejected', 'none']

/** One row in the list: masked numbers only. */
const row = (k, people) => ({
  ...withId(k),
  host: people.get(String(k.host)) || { id: String(k.host) },
  aadhaar: { name: k.aadhaar?.name, last4: k.aadhaar?.last4 },
  bank: { holder: k.bank?.holder, last4: k.bank?.last4, ifsc: k.bank?.ifsc, bankName: k.bank?.bankName },
  upi: k.upi || '',
  submittedAt: k.submittedAt,
})

kycAdmin.get(
  '/',
  ah(async (req, res) => {
    const q = req.query
    const pg = paging(q)
    const find = {}
    if (STATUSES.includes(q.status)) find.status = q.status
    if (q.q) {
      const r = rx(q.q)
      const ids = await User.find({ $or: [{ name: r }, { phone: r }, { 'host.displayName': r }] }, { _id: 1 }).limit(200).lean()
      find.$or = [{ 'bank.last4': r }, { 'aadhaar.last4': r }, { 'aadhaar.name': r }, { host: { $in: ids.map(x => x._id) } }]
    }
    const [items, total] = await Promise.all([
      HostKyc.find(find).sort({ status: 1, submittedAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
      HostKyc.countDocuments(find),
    ])
    const people = await whoMap(items.map(x => x.host))
    res.json(paged(items.map(x => row(x, people)), total, pg))
  }),
)

kycAdmin.get(
  '/:hostId',
  ah(async (req, res) => {
    const { hostId } = req.params
    if (!mongoose.isValidObjectId(hostId)) throw notFound('KYC')
    const k = await HostKyc.findOne({ host: hostId }).lean()
    if (!k) throw notFound('KYC')
    const [u, withdrawals] = await Promise.all([
      User.findById(hostId).lean(),
      Withdrawal.find({ host: hostId }).sort({ createdAt: -1 }).limit(10).lean(),
    ])
    res.json({
      kyc: {
        ...kycOut(k),
        id: String(k._id),
        host: who(u),
        phone: u?.phone,
        // The name REBU already holds for her, so the admin can compare.
        profileName: u?.host?.displayName || u?.name,
        reviewedBy: k.reviewedBy,
        history: k.history || [],
        photos: { front: k.aadhaar?.front, back: k.aadhaar?.back, passbook: k.bank?.passbook },
      },
      withdrawals: withdrawals.map(w => ({ id: String(w._id), amount: w.amount, net: w.net, status: w.status, createdAt: w.createdAt })),
    })
  }),
)

// The full Aadhaar and account numbers. Every look is written to the audit log.
kycAdmin.post(
  '/:hostId/reveal',
  ah(async (req, res) => {
    const k = await HostKyc.findOne({ host: req.params.hostId }).select('+aadhaar.number +bank.account').lean()
    if (!k) throw notFound('KYC')
    await audit(req, 'Viewed full KYC details', k._id, { host: String(k.host) })
    res.json({ aadhaar: k.aadhaar?.number, account: k.bank?.account, ifsc: k.bank?.ifsc, holder: k.bank?.holder, upi: k.upi || '' })
  }),
)

/** Loads her KYC row with the numbers, or 404. */
async function load(hostId) {
  if (!mongoose.isValidObjectId(hostId)) throw notFound('KYC')
  const k = await HostKyc.findOne({ host: hostId }).select('+aadhaar.number +bank.account')
  if (!k) throw notFound('KYC')
  return k
}

kycAdmin.post(
  '/:hostId/verify',
  ah(async (req, res) => {
    const k = await load(req.params.hostId)
    if (k.status === 'verified') throw conflict('These details are already verified.')
    if (k.status === 'none') throw conflict('This host hasn’t sent her details yet.')
    await withTxn(async s => {
      k.status = 'verified'
      k.reason = ''
      k.reviewedBy = req.admin.name
      k.reviewedAt = new Date()
      k.history.push({ at: new Date(), by: req.admin.name, action: 'Verified' })
      await k.save({ session: s })
      await syncPayoutMethods(k, s)
    })
    await audit(req, 'Verified host KYC', k._id, { host: String(k.host) })
    toUser(k.host, 'kyc:update', { status: 'verified' })
    toAdmins('kyc:update', { host: String(k.host), status: 'verified' })
    notify(k.host, {
      kind: 'payout',
      title: 'KYC verified ✅',
      body: `Your bank account ending ${k.bank.last4} is verified. You can withdraw your earnings now.`,
      deeplink: 'rebu://host/withdrawals',
      push: 'always',
    })
    res.json({ kyc: kycOut(k) })
  }),
)

kycAdmin.post(
  '/:hostId/reject',
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Tell her what to fix.').max(300) }), req.body)
    const k = await load(req.params.hostId)
    if (k.status === 'none') throw conflict('This host hasn’t sent her details yet.')
    k.status = 'rejected'
    k.reason = reason
    k.reviewedBy = req.admin.name
    k.reviewedAt = new Date()
    k.history.push({ at: new Date(), by: req.admin.name, action: 'Rejected', note: reason })
    await k.save()
    await audit(req, 'Rejected host KYC', k._id, { host: String(k.host), reason })
    toUser(k.host, 'kyc:update', { status: 'rejected' })
    toAdmins('kyc:update', { host: String(k.host), status: 'rejected' })
    notify(k.host, { kind: 'payout', title: 'KYC needs a fix', body: reason, deeplink: 'rebu://host/kyc', push: 'always' })
    res.json({ kyc: kycOut(k) })
  }),
)

const bankEdit = z.object({
  ...bankFields,
  passbook: z.string().trim().url().optional(),
  upi: upiField.optional().or(z.literal('')),
  note: z.string().trim().max(300).optional(),
})

// The only way a verified payout account changes. The host can't do this.
kycAdmin.patch(
  '/:hostId/bank',
  ah(async (req, res) => {
    const b = parse(bankEdit, req.body)
    const k = await load(req.params.hostId)
    // A withdrawal in flight was snapshotted against the old account; changing
    // it now would pay the wrong place or make the record untraceable.
    const open = await Withdrawal.countDocuments({ host: k.host, status: { $in: ['requested', 'processing'] } })
    if (open) throw conflict('Finish or reject her pending withdrawal before changing the account.')
    const before = `${k.bank?.holder} · ••${k.bank?.last4} · ${k.bank?.ifsc}${k.upi ? ` · ${k.upi}` : ''}`
    await withTxn(async s => {
      k.bank = { ...k.bank.toObject?.(), holder: b.holder, account: b.account, last4: b.account.slice(-4), ifsc: b.ifsc, bankName: b.bankName, branch: b.branch, passbook: b.passbook || k.bank?.passbook }
      k.upi = b.upi || ''
      k.history.push({ at: new Date(), by: req.admin.name, action: 'Changed payout account', note: `${b.note ? `${b.note} — ` : ''}was ${before}` })
      await k.save({ session: s })
      if (k.status === 'verified') await syncPayoutMethods(k, s)
    })
    await audit(req, 'Changed host payout account', k._id, { host: String(k.host), was: before })
    toUser(k.host, 'kyc:update', { status: k.status })
    notify(k.host, {
      kind: 'payout',
      title: 'Payout account updated',
      body: `REBU updated your payout account to the one ending ${k.bank.last4}.`,
      deeplink: 'rebu://host/withdrawals',
      push: 'always',
    })
    res.json({ kyc: kycOut(k) })
  }),
)
