// Host KYC end to end: a host sends her Aadhaar and bank details, can't withdraw
// until an admin verifies them, can never edit the saved account herself, and
// only the panel can change it afterwards. Run via test-all.js.
import { connectDb, disconnectDb } from '../src/config/db.js'
import { loadConfig } from '../src/modules/config/config.service.js'
import { signUserToken } from '../src/core/auth.js'
import { User } from '../src/modules/users/user.model.js'
import { HostKyc, PayoutMethod } from '../src/modules/hosts/hosts.models.js'
import { Withdrawal } from '../src/modules/earnings/earnings.models.js'
import { recordEarning } from '../src/modules/wallet/economy.service.js'

const API = process.env.API || 'http://127.0.0.1:4210'
let pass = 0
const fails = []
const check = (name, ok, detail) => {
  if (ok) {
    pass++
    console.log(`  ✓ ${name}`)
  } else {
    fails.push(name)
    console.log(`  ✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ''}`)
  }
}
async function call(method, path, token, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}
const as = token => ({
  get: p => call('GET', p, token),
  post: (p, b) => call('POST', p, token, b),
  patch: (p, b) => call('PATCH', p, token, b),
  del: p => call('DELETE', p, token),
})
async function login(email, password) {
  const r = await call('POST', '/api/auth/admin/login', undefined, { email, password })
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status}`)
  return as(r.data.token)
}

await connectDb()
await loadConfig()
const health = await fetch(`${API}/health`).catch(() => null)
if (!health?.ok) {
  console.error(`Server not reachable at ${API}`)
  process.exit(1)
}

const host = await User.findOne({ phone: '9000000003' })
const fan = await User.findOne({ phone: '9999999999' })
const id = host._id
await Promise.all([HostKyc.deleteMany({ host: id }), PayoutMethod.deleteMany({ host: id }), Withdrawal.deleteMany({ host: id })])
// Enough earnings to withdraw from.
await recordEarning(id, { source: 'gift', coins: 20000, from: fan._id, fromName: 'Arjun', detail: 'Rose' })

const H = as(signUserToken(host))
const sup = await login('admin@rebu.app', 'admin123')

const AADHAAR = '234567890124' // passes the Verhoeff check
const PHOTO = 'https://example.com/a.jpg'
const details = {
  aadhaarName: 'Riya Sharma',
  aadhaarNumber: AADHAAR,
  aadhaarFront: PHOTO,
  aadhaarBack: PHOTO,
  holder: 'Riya Sharma',
  account: '123456789012',
  ifsc: 'HDFC0001234',
  bankName: 'HDFC Bank',
  upi: 'riya@okaxis',
}

console.log('\nhost KYC')
let r = await H.get('/api/host/kyc')
check('before anything: status none', r.status === 200 && r.data.kyc.status === 'none', r.data)

r = await H.post('/api/host/withdrawals', { amount: 600, methodId: String(id) })
check('withdrawal without KYC → kyc_required', r.status === 400 && r.data.error?.code === 'kyc_required', r.data)

r = await H.post('/api/host/kyc', { ...details, aadhaarNumber: '12345' })
check('short Aadhaar number refused', r.status === 400, r.data)
r = await H.post('/api/host/kyc', { ...details, ifsc: 'NOPE1' })
check('bad IFSC refused', r.status === 400, r.data)
r = await H.post('/api/host/kyc', { ...details, upi: 'not-a-upi' })
check('bad UPI ID refused', r.status === 400, r.data)

r = await H.post('/api/host/kyc', details)
check('submit → pending, numbers masked in the reply', r.status === 201 && r.data.kyc.status === 'pending' && r.data.kyc.aadhaar.number === 'XXXX XXXX 0124' && r.data.kyc.bank.last4 === '9012' && !JSON.stringify(r.data).includes(AADHAAR), r.data)

r = await H.post('/api/host/kyc', details)
check('can’t resubmit while it’s being checked', r.status === 409, r.data)

r = await H.post('/api/host/payout-methods', { kind: 'upi', upi: 'riya@okicici' })
check('host can no longer add her own payout account (404)', r.status === 404, r.status)

r = await H.post('/api/host/withdrawals', { amount: 600, methodId: String(id) })
check('still can’t withdraw while pending', r.status === 400 && r.data.error?.code === 'kyc_required', r.data)

console.log('\nadmin review')
r = await sup.get('/api/admin/kyc?status=pending')
check('pending list shows her, masked', r.status === 200 && r.data.items.some(x => x.bank.last4 === '9012') && !JSON.stringify(r.data).includes(AADHAAR), r.data?.items?.[0])

r = await sup.post(`/api/admin/kyc/${id}/reject`, { reason: 'The back of the card is blurred.' })
check('reject with a reason', r.status === 200 && r.data.kyc.status === 'rejected' && r.data.kyc.reason.includes('blurred'), r.data)

r = await H.get('/api/host/kyc')
check('host sees the rejection and can edit again', r.data.kyc.status === 'rejected' && r.data.kyc.canEdit === true, r.data.kyc)

r = await H.post('/api/host/kyc', details)
check('resubmit after a rejection', r.status === 201 && r.data.kyc.status === 'pending', r.data)

r = await sup.post(`/api/admin/kyc/${id}/reveal`, {})
check('admin reveal returns the full numbers', r.status === 200 && r.data.aadhaar === AADHAAR && r.data.account === '123456789012', r.status)

r = await sup.post(`/api/admin/kyc/${id}/verify`, {})
check('verify', r.status === 200 && r.data.kyc.status === 'verified', r.data)

const methods = await PayoutMethod.find({ host: id }).sort({ kind: 1 }).lean()
check('verifying creates the managed bank + UPI accounts', methods.length === 2 && methods.every(m => m.managed) && methods.find(m => m.kind === 'bank')?.account === '123456789012' && methods.find(m => m.kind === 'upi')?.upi === 'riya@okaxis', methods.map(m => m.kind))

r = await H.get('/api/host/payout-methods')
check('app sees them read-only, account masked', r.status === 200 && r.data.items.length === 2 && r.data.kyc.status === 'verified' && r.data.items.every(m => !m.account || m.account.startsWith('••')), r.data)

r = await H.post('/api/host/kyc', details)
check('verified host can’t change her own details', r.status === 409, r.data)
r = await H.del(`/api/host/payout-methods/${methods[0]._id}`)
check('verified host can’t delete the account (404)', r.status === 404, r.status)

console.log('\nwithdrawing')
const bank = methods.find(m => m.kind === 'bank')
r = await H.post('/api/host/withdrawals', { amount: 600, methodId: String(bank._id) })
check('withdrawal now goes through, snapshotting the verified account', r.status === 201 && r.data.withdrawal.method.account === '••9012', r.data)
const wId = r.data?.withdrawal?.id

r = await sup.patch(`/api/admin/kyc/${id}/bank`, { holder: 'Riya Sharma', account: '999988887777', ifsc: 'ICIC0004321' })
check('account can’t be changed while a withdrawal is open', r.status === 409, r.data)

await Withdrawal.updateOne({ _id: wId }, { $set: { status: 'paid', paidAt: new Date() } })
r = await sup.patch(`/api/admin/kyc/${id}/bank`, { holder: 'Riya Sharma', account: '999988887777', ifsc: 'ICIC0004321', bankName: 'ICICI Bank', upi: '', note: 'She called support.' })
check('admin changes the account', r.status === 200 && r.data.kyc.bank.last4 === '7777' && r.data.kyc.bank.ifsc === 'ICIC0004321', r.data)

const after = await PayoutMethod.find({ host: id }).lean()
check('managed accounts follow the change; the UPI one is gone', after.length === 1 && after[0].account === '999988887777', after.map(m => m.kind))

const saved = await HostKyc.findOne({ host: id }).lean()
check('the change is in her KYC history with who did it', saved.history.some(h => h.action === 'Changed payout account' && h.by && h.note.includes('support')), saved.history)

r = await H.get('/api/host/kyc')
check('host sees the new account, still read-only', r.data.kyc.bank.last4 === '7777' && r.data.kyc.canEdit === false, r.data.kyc)

console.log('\naccess')
const mod = await login('priya@rebu.app', 'mod123')
const sp = await login('rohit@rebu.app', 'support123')
check('a role with the KYC page gets in', (await mod.get('/api/admin/kyc')).status === 200)
check('a role without it is refused', (await sp.get('/api/admin/kyc')).status === 403)
check('no token → 401', (await call('GET', '/api/admin/kyc')).status === 401)
check('a host can’t reach the admin KYC API', (await H.get('/api/admin/kyc')).status === 401)

console.log(`\n${pass} passed, ${fails.length} failed`)
if (fails.length) console.log(fails.map(f => `  - ${f}`).join('\n'))
await disconnectDb()
process.exit(fails.length ? 1 : 0)
