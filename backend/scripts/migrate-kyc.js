// One-off: give every host who already saved a payout account a KYC row, so
// nobody loses the account they are being paid into when KYC starts.
//
//   node --env-file=.env scripts/migrate-kyc.js          # report only
//   node --env-file=.env scripts/migrate-kyc.js --apply  # write
//   node --env-file=.env scripts/migrate-kyc.js --apply --verify
//
// Without --verify the rows land as `rejected` with a reason, so each host is
// asked for her Aadhaar before her next withdrawal. With --verify the accounts
// already in use are trusted and only the Aadhaar stays blank.
import { connectDb, disconnectDb } from '../src/config/db.js'
import { HostKyc, PayoutMethod } from '../src/modules/hosts/hosts.models.js'

const apply = process.argv.includes('--apply')
const trust = process.argv.includes('--verify')
const REASON = 'Please send your Aadhaar card to confirm the bank account we already have for you.'

await connectDb()
const methods = await PayoutMethod.find({}).sort({ createdAt: -1 }).lean()
const byHost = new Map()
for (const m of methods) {
  const k = String(m.host)
  const cur = byHost.get(k) || {}
  if (m.kind === 'bank' && !cur.bank) cur.bank = m
  if (m.kind === 'upi' && !cur.upi) cur.upi = m
  byHost.set(k, cur)
}

let made = 0
let skipped = 0
for (const [host, { bank, upi }] of byHost) {
  if (await HostKyc.exists({ host })) {
    skipped++
    continue
  }
  if (!bank) {
    skipped++ // UPI only: she has to send bank details anyway
    continue
  }
  made++
  if (!apply) continue
  await HostKyc.create({
    host,
    bank: { holder: bank.holder, account: bank.account, last4: String(bank.account).slice(-4), ifsc: bank.ifsc },
    upi: upi?.upi || '',
    status: trust ? 'verified' : 'rejected',
    reason: trust ? '' : REASON,
    submittedAt: bank.createdAt,
    reviewedBy: 'Migration',
    reviewedAt: new Date(),
    history: [{ at: new Date(), by: 'Migration', action: trust ? 'Verified' : 'Imported', note: 'Carried over from her saved payout account.' }],
  })
  if (trust) await PayoutMethod.updateMany({ host }, { $set: { managed: true } })
}

console.log(`${apply ? 'Wrote' : 'Would write'} ${made} KYC row(s) as ${trust ? 'verified' : 'rejected (Aadhaar needed)'}; skipped ${skipped}.`)
if (!apply) console.log('Re-run with --apply to write.')
await disconnectDb()
