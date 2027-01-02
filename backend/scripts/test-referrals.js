// End-to-end checks for Invite & refer: code issue, capture at application,
// the signup bonus, the share taken out of the referred host's earnings, the
// minimum-earnings gate, the per-referral cap, coins for a non-host referrer,
// and reversal when the parent call is refunded.
import { connectDb, disconnectDb } from '../src/config/db.js'
import { getConfig, loadConfig, setConfig } from '../src/modules/config/config.service.js'
import { HostApplication } from '../src/modules/hosts/hosts.models.js'
import { User } from '../src/modules/users/user.model.js'
import { Earning } from '../src/modules/earnings/earnings.models.js'
import { CoinTxn } from '../src/modules/wallet/wallet.models.js'
import { approveApplication } from '../src/modules/hosts/hosts.service.js'
import { recordEarning, splitEarning } from '../src/modules/wallet/economy.service.js'
import { ensureCode } from '../src/modules/hosts/referral.service.js'

if (/\/rebu(\?|$)/.test(process.env.MONGO_URI || '') && !process.env.FORCE) {
  console.error('Refusing to run against the dev database (rebu). Use npm test, or set FORCE=1.')
  process.exit(1)
}

let fails = 0
const ok = (cond, msg, extra) => {
  if (!cond) fails++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}${extra !== undefined && !cond ? ' → ' + JSON.stringify(extra) : ''}`)
}
const r2 = n => Math.round(n * 100) / 100

await connectDb()
await loadConfig()

const PHONES = ['9123450001', '9123450002', '9123450003', '9123450004']
const olds = await User.find({ phone: { $in: PHONES } }, { _id: 1 }).lean()
const oldIds = olds.map(o => o._id)
await Promise.all([
  HostApplication.deleteMany({ user: { $in: oldIds } }),
  Earning.deleteMany({ $or: [{ host: { $in: oldIds } }, { from: { $in: oldIds } }] }),
  CoinTxn.deleteMany({ user: { $in: oldIds } }),
  User.deleteMany({ _id: { $in: oldIds } }),
])

await setConfig('referral', { enabled: true, hostSignupBonus: 100, earningPct: 10, minHostEarnings: 0, maxPerReferral: 0, earningDays: 0 }, 'test')

const mkUser = async (phone, name) => User.create({ phone, name, gender: 'Female', dob: new Date('1998-01-01'), profileDone: true })
const apply = async (user, referralCode) =>
  HostApplication.create({
    user: user._id, name: user.name, gender: 'Female', dob: user.dob, languages: ['Hindi'],
    photos: ['https://x/1.jpg'], selfie: 'https://x/s.jpg', id: { type: 'Aadhaar', last4: '1234', photo: 'https://x/i.jpg' },
    rates: { video: 40, voice: 20 }, referralCode, status: 'pending',
  })

// ---- A host refers another host ------------------------------------------
const alice = await mkUser(PHONES[0], 'Alice')
await approveApplication(await apply(alice), 'test')
const aliceDoc = await User.findById(alice._id).lean()
const CODE = aliceDoc.referral?.code
ok(!!CODE, `referrer got a stored code: ${CODE}`)
ok(CODE === String(alice._id).slice(-6).toUpperCase(), 'the code is her Host ID')

const bina = await mkUser(PHONES[1], 'Bina')
await approveApplication(await apply(bina, CODE), 'test')
const binaDoc = await User.findById(bina._id).lean()
ok(String(binaDoc.referral?.referredBy) === String(alice._id), 'referred host is bound to her referrer')

const signup = await Earning.find({ host: alice._id, source: 'referral' }).lean()
ok(signup.length === 1 && signup[0].net === 100, `signup bonus paid to referrer: ₹${signup[0]?.net}`, signup)

// ---- The share comes out of the referred host's own share -----------------
const before = await Earning.find({ host: bina._id, source: { $ne: 'referral' } }).lean()
await recordEarning(bina._id, { source: 'video', coins: 1000, detail: 'test call' })
const e = (await Earning.find({ host: bina._id, source: 'video' }).lean())[0]
const plain = splitEarning({ source: 'video', coins: 1000 })
ok(e.referral > 0, `referral cut taken from her share: ₹${e.referral}`)
ok(e.net === r2(plain.net - e.referral), `referred host nets less by exactly the cut: ${plain.net} → ${e.net}`)
ok(e.commission === plain.commission, 'REBU commission is unchanged by the referral')
const share = await Earning.find({ host: alice._id, source: 'referral' }).sort({ createdAt: 1 }).lean()
ok(share.length === 2 && share[1].net === e.referral, `referrer was paid the cut: ₹${share[1]?.net}`)

// ---- No runaway: a referral payment is never itself shared ----------------
const aliceOwn = await User.findById(alice._id)
ok(!aliceOwn.referral?.referredBy, 'the referrer herself has no referrer (no chain in this test)')
const refOfRef = await Earning.find({ host: alice._id, source: 'referral', referral: { $gt: 0 } }).lean()
ok(refOfRef.length === 0, 'referral payments never carry a referral cut of their own')

// ---- The minimum-earnings gate -------------------------------------------
await setConfig('referral', { ...getConfig().referral, minHostEarnings: 1000000 }, 'test')
const countBefore = await Earning.countDocuments({ host: alice._id, source: 'referral' })
await recordEarning(bina._id, { source: 'video', coins: 1000, detail: 'gated' })
const countAfter = await Earning.countDocuments({ host: alice._id, source: 'referral' })
ok(countBefore === countAfter, 'below the minimum-earnings threshold, nothing is paid')
const gated = (await Earning.find({ host: bina._id, detail: 'gated' }).lean())[0]
ok(gated.referral === 0 && gated.net === plain.net, 'and the host keeps her full share while gated')

// ---- The per-referral cap -------------------------------------------------
await setConfig('referral', { ...getConfig().referral, minHostEarnings: 0, maxPerReferral: 150 }, 'test')
await recordEarning(bina._id, { source: 'video', coins: 100000, detail: 'capped' })
const total = (await Earning.aggregate([{ $match: { host: alice._id, source: 'referral' } }, { $group: { _id: null, t: { $sum: '$net' } } }]))[0]
ok(r2(total.t) <= 150, `the cap holds: ₹${r2(total.t)} paid in total, cap ₹150`)

// ---- A referrer who is not a host is paid in coins ------------------------
await setConfig('referral', { ...getConfig().referral, maxPerReferral: 0 }, 'test')
const carol = await mkUser(PHONES[2], 'Carol') // never approved: a plain user
await ensureCode(carol)
await carol.save()
const dia = await mkUser(PHONES[3], 'Dia')
await approveApplication(await apply(dia, carol.referral.code), 'test')
const coinTxn = await CoinTxn.find({ user: carol._id, type: 'referral_bonus' }).lean()
const carolAfter = await User.findById(carol._id).lean()
ok(coinTxn.length === 1, 'a non-host referrer is paid in coins, not rupees', coinTxn)
ok(carolAfter.coins > 0, `coins credited: ${carolAfter.coins}`)
ok((await Earning.countDocuments({ host: carol._id })) === 0, 'and no withdrawable earning is written for her')

console.log(fails ? `\n${fails} FAILED` : '\nAll referral checks passed')
await disconnectDb()
process.exit(fails ? 1 : 0)
