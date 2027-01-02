// Host KYC: Aadhaar plus the bank account (and optional UPI ID) she is paid
// into. A host submits it once; an admin checks the documents and verifies it.
// After that only an admin can change the account — the app shows it read-only.
import { z } from 'zod'
import { HostKyc, PayoutMethod } from './hosts.models.js'
import { maskAccount } from './hosts.service.js'

export const maskAadhaar = n => (n ? `XXXX XXXX ${String(n).slice(-4)}` : undefined)

export const upiField = z
  .string()
  .trim()
  .regex(/^[\w.-]{2,}@[a-zA-Z]{2,}$/, 'Enter a valid UPI ID')

export const bankFields = {
  holder: z.string().trim().min(2, 'Enter the account holder’s name').max(80),
  account: z.string().trim().regex(/^\d{9,18}$/, 'Account number must be 9–18 digits'),
  ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code'),
  bankName: z.string().trim().max(80).optional(),
  branch: z.string().trim().max(80).optional(),
}

/** What the host's app sees: never a full Aadhaar or account number. */
export function kycOut(k) {
  if (!k || k.status === 'none') return { status: 'none' }
  return {
    status: k.status,
    reason: k.reason || '',
    submittedAt: k.submittedAt,
    reviewedAt: k.reviewedAt,
    aadhaar: {
      name: k.aadhaar?.name,
      number: k.aadhaar?.last4 ? `XXXX XXXX ${k.aadhaar.last4}` : undefined,
      last4: k.aadhaar?.last4,
      front: k.aadhaar?.front,
      back: k.aadhaar?.back,
    },
    bank: {
      holder: k.bank?.holder,
      account: k.bank?.last4 ? `••${k.bank.last4}` : undefined,
      last4: k.bank?.last4,
      ifsc: k.bank?.ifsc,
      bankName: k.bank?.bankName,
      branch: k.bank?.branch,
    },
    upi: k.upi || '',
    // Only a host who never got through can edit her own details.
    canEdit: k.status === 'none' || k.status === 'rejected',
  }
}

/**
 * Rebuild the host's payout accounts from her verified KYC: one bank account,
 * plus her UPI ID if she gave one. Both are `managed`, so the app can't touch
 * them. Anything she saved herself before KYC is dropped.
 */
export async function syncPayoutMethods(kyc, session) {
  const host = kyc.host
  const opts = session ? { session } : {}
  const wanted = [
    {
      host,
      kind: 'bank',
      holder: kyc.bank.holder,
      account: kyc.bank.account,
      ifsc: kyc.bank.ifsc,
      label: `Bank ${maskAccount(kyc.bank.account)}`,
      managed: true,
    },
    ...(kyc.upi ? [{ host, kind: 'upi', holder: kyc.bank.holder, upi: kyc.upi, label: `UPI · ${kyc.upi}`, managed: true }] : []),
  ]
  await PayoutMethod.deleteMany({ host }, opts)
  const made = await PayoutMethod.create(wanted, { ...opts, ordered: true })
  return made
}

/** Her KYC row, with the full numbers loaded (admin paths only). */
export const kycWithSecrets = hostId => HostKyc.findOne({ host: hostId }).select('+aadhaar.number +bank.account')

export const isVerified = k => k?.status === 'verified'

export { HostKyc }
