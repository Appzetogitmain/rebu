// What an admin does in the panel reaches the app, and what users and hosts do
// reaches the panel (own server + db, see test-all.js):
//  - account changes (coins, price, level, earnings, verification) push to the open app
//  - suspend/ban works the same from the Users and Hosts pages, ends calls and lives, and timed ones lift themselves
//  - settings changes tell open apps to re-read the config; maintenance mode closes the API
import { io as ioc } from 'socket.io-client'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { User } from '../src/modules/users/user.model.js'
import { Live } from '../src/modules/lives/live.model.js'

if (/\/rebu(\?|$)/.test(process.env.MONGO_URI || '')) {
  console.error('Refusing to run against the dev database (rebu).')
  process.exit(1)
}

const ROOT = process.env.API || 'http://127.0.0.1:4208'
let passed = 0
let fails = 0
const ok = (cond, msg, extra) => {
  cond ? passed++ : fails++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}${extra !== undefined && !cond ? ' → ' + JSON.stringify(extra) : ''}`)
}
const section = t => console.log(`\n${t}`)
async function call(method, path, token, body) {
  const r = await fetch(`${ROOT}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: r.status, body: await r.json().catch(() => null) }
}
async function login(phone, code) {
  const s = await call('POST', '/auth/otp/send', null, { phone })
  const v = await call('POST', '/auth/otp/verify', null, { phone, code: code || s.body.devCode })
  // A number REBU has never seen gets no account from OTP alone any more — it
  // picks User or Host first. These tests all want ordinary users.
  if (v.body?.stage === 'choose') {
    const r = await call('POST', '/signup/user', v.body.signupToken, {
      name: 'Test User',
      gender: 'Male',
      dob: '2000-01-01',
      photos: ['https://example.com/photo.jpg'],
    })
    return r
  }
  return v
}
/** Socket that records events; got() waits for the next match and clears the log. */
async function connect(token, kind) {
  const s = ioc(ROOT, { auth: { token, kind }, transports: ['websocket'], forceNew: true })
  s.log = []
  s.onAny((event, data) => s.log.push({ event, data }))
  await new Promise((res, rej) => (s.once('connect', res), s.once('connect_error', rej)))
  s.got = async (event, match = () => true, ms = 3000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 25))) {
      const i = s.log.findIndex(x => x.event === event && match(x.data))
      if (i >= 0) return s.log.splice(i, 1)[0].data || {}
    }
    return null
  }
  return s
}

await connectDb()
const admin = (await call('POST', '/auth/admin/login', null, { email: 'admin@rebu.app', password: 'admin123' })).body.token
const user = (await login('9999999999', '123456')).body
const host = (await login('9000000001')).body
const uid = user.user.id
const hid = host.user.id
const U = await connect(user.token, 'user')
const H = await connect(host.token, 'user')
const P = await connect(admin, 'admin')
const mine = id => d => d.id === id

section('Account changes reach the open app')
let r = await call('POST', `/admin/users/${uid}/coins`, admin, { delta: 70, reason: 'Goodwill credit' })
let e = await U.got('wallet:update')
ok(r.status === 200 && e?.balance === r.body.balance, 'adding coins updates the balance in the app', e)
ok((await U.got('notification:new'))?.notification?.title === '70 coins added to your wallet', 'and tells the user')
ok(await P.got('user:updated', mine(uid)), 'open admin pages refresh too')
r = await call('PATCH', `/admin/users/${uid}`, admin, { verified: true })
ok(r.status === 200 && (await U.got('account:update')), 'blue tick reaches the app')
const cur = (await call('GET', `/admin/hosts/${hid}`, admin)).body.host
ok(typeof cur.dnd === 'boolean' && 'schedule' in cur && 'liveOn' in cur, 'host page has her availability settings')
r = await call('PATCH', `/admin/hosts/${hid}`, admin, { rates: { video: cur.rates.video === 40 ? 30 : 40 } })
ok(r.status === 200 && (await H.got('account:update')), 'a new call price reaches the host', r.body)
r = await call('POST', `/admin/hosts/${hid}/earnings`, admin, { amount: 900, reason: 'Contest prize' })
ok(r.status === 200 && (await H.got('account:update')) && (await H.got('notification:new')), 'an earnings correction reaches the host')

section('User and host changes reach the panel')
r = await call('PATCH', '/me', user.token, { bio: 'Loves long walks' })
ok(r.status === 200 && (await P.got('user:updated', mine(uid))), 'profile edit refreshes the user page')
ok((await call('GET', `/admin/users/${uid}`, admin)).body.user.bio === 'Loves long walks', 'and the new bio is there')
r = await call('PATCH', '/host/me', host.token, { available: { video: true } })
ok(r.status === 200 && (await P.got('user:updated', mine(hid))), 'a host going online refreshes the host page', r.body)
const kycR = await call('POST', '/host/kyc', host.token, {
  aadhaarName: 'Test Host',
  aadhaarNumber: '234567890124',
  aadhaarFront: 'https://example.com/front.jpg',
  aadhaarBack: 'https://example.com/back.jpg',
  holder: 'Test Host',
  account: '123456789012',
  ifsc: 'HDFC0001234',
})
await call('POST', `/admin/kyc/${hid}/verify`, admin, {})
const pm = await call('GET', '/host/payout-methods', host.token)
r = await call('POST', '/host/withdrawals', host.token, { amount: 500, methodId: pm.body.items?.[0]?.id })
ok(r.status === 201 && (await P.got('withdrawal:new')), 'a withdrawal request alerts the panel', [kycR.body, pm.body, r.body])

section('Suspend and ban')
const statuses = async () => {
  const u = await User.findById(hid).lean()
  return `${u.status}/${u.host.status}`
}
const live = await call('POST', '/lives', host.token, { mode: 'live', title: 'Hello' })
r = await call('POST', `/admin/users/${hid}/status`, admin, { status: 'suspended', reason: 'Test', days: 1 })
ok(r.status === 200 && (await statuses()) === 'suspended/suspended', 'suspending a host from the Users page suspends the host too', await statuses())
ok((await H.got('account:status'))?.status === 'suspended', 'the app is told')
ok(live.status === 201 && (await Live.findOne({ owner: hid }).sort({ createdAt: -1 }).lean()).status !== 'live', 'her live has ended', live.body)
r = await login('9000000001')
ok(r.status === 403, 'a suspended account can’t sign in', r.body)
await User.updateOne({ _id: hid }, { $set: { suspendedUntil: new Date(Date.now() - 1000) } })
r = await call('GET', '/me', host.token)
ok(r.status === 200 && (await statuses()) === 'active/active', 'a timed suspension lifts itself when it’s over', await statuses())
await call('POST', `/admin/hosts/${hid}/status`, admin, { status: 'banned', reason: 'Test' })
ok((await call('GET', '/me', host.token)).status === 403, 'banned from the Hosts page: blocked')
await call('POST', `/admin/users/${hid}/status`, admin, { status: 'active' })
ok((await statuses()) === 'active/active' && (await call('GET', '/host/me', host.token)).status === 200, 'reactivated from the Users page: she can host again', await statuses())

section('Settings')
const { settings } = (await call('GET', '/admin/config', admin)).body.config
const put = patch => call('PUT', '/admin/config/settings', admin, { value: { ...settings, ...patch } })
U.log.length = 0
P.log.length = 0
r = await put({ features: { ...settings.features, agencies: false } })
ok(r.status === 200 && (await U.got('config:update'))?.key === 'settings', 'open apps are told to re-read settings', r.body)
ok((await call('GET', '/config')).body.settings.features.agencies === false, 'and get the new switch')
r = await call('POST', '/host/agency', host.token, { code: 'ANYCODE' })
ok(r.status === 403, 'Agencies off: no joining by code', r.body)
r = await put({ maintenance: true, maintenanceMessage: 'Back at 6 PM' })
ok(r.status === 200, 'maintenance on')
r = await call('GET', '/hosts', user.token)
ok(r.status === 503 && r.body.error.code === 'maintenance' && r.body.error.message === 'Back at 6 PM', 'the app API is closed with the admin’s message', r.body)
ok((await call('POST', '/auth/otp/send', null, { phone: '9999999999' })).status === 503, 'no new sign-ins')
ok((await call('GET', '/config')).body.settings.maintenance === true && (await call('GET', '/me', user.token)).status === 200, 'the app can still load the message and keeps its session')
ok((await call('POST', '/calls/000000000000000000000000/end', user.token)).status !== 503, 'a running call can still be ended')
ok((await call('GET', '/admin/users', admin)).status === 200 && (await call('POST', '/auth/admin/login', null, { email: 'admin@rebu.app', password: 'admin123' })).status === 200, 'the admin panel keeps working')
r = await put({})
ok(r.status === 200 && (await call('GET', '/hosts', user.token)).status === 200, 'maintenance off: open again')

for (const s of [U, H, P]) s.disconnect()
await disconnectDb()
console.log(`\n${passed} passed, ${fails} failed`)
process.exit(fails ? 1 : 0)
