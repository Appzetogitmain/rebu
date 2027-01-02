// The admin panel's two App settings pages, end to end (own server + db, see
// test-all.js). What's checked:
//  - every setting belongs to exactly one page (startup assertion)
//  - a scoped save only touches its own fields, and never the other page's half
//    of features / limits / the support lists
//  - a role without the host page can't change host rules, and vice versa
//  - support topics and questions reach the app tagged with their audience
import { connectDb, disconnectDb } from '../src/config/db.js'
import { getConfig, loadConfig } from '../src/modules/config/config.service.js'
import { assertScopesCoverSettings, leafPaths, scopesFor } from '../src/modules/config/settingsScope.js'
import { DEFAULT_CONFIG } from '../src/modules/config/defaults.js'
import { Admin, Role, loadRoles } from '../src/modules/admins/admin.model.js'

if (/\/rebu(\?|$)/.test(process.env.MONGO_URI || '') && !process.env.FORCE) {
  console.error('Refusing to run against the dev database (rebu).')
  process.exit(1)
}

const B = (process.env.API || 'http://127.0.0.1:4212') + '/api'
let fails = 0
let passed = 0
const ok = (cond, msg, extra) => {
  cond ? passed++ : fails++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}${extra !== undefined && !cond ? ' → ' + JSON.stringify(extra) : ''}`)
}
const section = t => console.log(`\n${t}`)
async function call(method, path, token, body) {
  const r = await fetch(B + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: r.status, body: await r.json().catch(() => null) }
}

await connectDb()
await loadConfig()

const admin = (await call('POST', '/auth/admin/login', null, { email: 'admin@rebu.app', password: 'admin123' })).body.token
const settings = async () => (await call('GET', '/admin/config', admin)).body.config.settings
const pub = async () => (await call('GET', '/config')).body
const save = (scope, patch, token = admin) => call('PUT', `/admin/config/settings/${scope}`, token, { value: patch })

// ─────────────────────────────────────────────────────────────────────────────
section('Every setting is on exactly one page')
{
  let error = null
  try {
    assertScopesCoverSettings(DEFAULT_CONFIG.settings)
  } catch (e) {
    error = e.message
  }
  ok(!error, 'the scope map covers every default setting', error)

  const orphans = leafPaths(DEFAULT_CONFIG.settings).filter(p => scopesFor(p).length === 0)
  ok(orphans.length === 0, 'no setting is missing from both pages', orphans)

  // A field invented now must fail the check, or the guard is worthless.
  let caught = null
  try {
    assertScopesCoverSettings({ ...DEFAULT_CONFIG.settings, somethingNew: true })
  } catch (e) {
    caught = e.message
  }
  ok(!!caught && caught.includes('somethingNew'), 'a new setting with no page fails the startup check', caught)
}

// ─────────────────────────────────────────────────────────────────────────────
section('A scoped save changes only its own fields')
{
  const before = await settings()
  const r = await save('host', { hostApply: { ...before.hostApply, minAge: 21 } })
  ok(r.status === 200, 'host page saves a host rule', r.body)
  const after = await settings()
  ok(after.hostApply.minAge === 21, 'the host rule is saved', after.hostApply.minAge)

  // Everything outside the host scope must be byte-identical.
  const untouched = ['maintenance', 'maintenanceMessage', 'minVersion', 'latestVersion', 'forceUpdate', 'login', 'otp', 'moderation', 'limits', 'support']
  const moved = untouched.filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
  ok(moved.length === 0, 'nothing outside the host page moved', moved)

  await save('host', { hostApply: before.hostApply })
}

// ─────────────────────────────────────────────────────────────────────────────
section('The two pages own different halves of features and limits')
{
  // The user page switches a user feature off; the host switches stay as they were.
  const before = await settings()
  await save('user', { features: { gifts: false } })
  let now = (await settings()).features
  ok(now.gifts === false, 'user page turns gifts off', now.gifts)
  ok(now.goLive === before.features.goLive && now.rooms === before.features.rooms, 'host feature switches survive a user save', now)

  // And the other way round, with the user switch still off.
  await save('host', { features: { goLive: false } })
  now = (await settings()).features
  ok(now.goLive === false && now.gifts === false, 'both halves hold at once', now)

  // Neither page may reach into the other's fields.
  const a = await save('user', { features: { goLive: true } })
  ok(a.status === 403 && /features.goLive/.test(JSON.stringify(a.body)), 'user page is refused a host feature', a.body)
  const b = await save('host', { features: { gifts: true } })
  ok(b.status === 403 && /features.gifts/.test(JSON.stringify(b.body)), 'host page is refused a user feature', b.body)
  const c = await save('host', { maintenance: true })
  ok(c.status === 403, 'host page is refused maintenance mode', c.body)
  const d = await save('host', { limits: { freeMessagesPerDay: 5 } })
  ok(d.status === 403, 'host page is refused the user chat allowance', d.body)

  await save('user', { features: { gifts: true } })
  await save('host', { features: { goLive: true } })
  ok(getConfig().settings.maintenance === false, 'maintenance never turned on', getConfig().settings.maintenance)
}

// ─────────────────────────────────────────────────────────────────────────────
section('Help & support: one list, two audiences')
{
  const before = await settings()
  const userRows = before.support.topics.filter(t => t.audience !== 'host')
  const hostRows = before.support.topics.filter(t => t.audience !== 'user')

  // The user page sends only its own rows; the host rows must come back intact.
  const r = await save('user', { support: { topics: [...userRows, { id: 'newuser', title: 'Recharge failed', sub: '', icon: 'card', active: true, audience: 'user' }] } })
  ok(r.status === 200, 'user page adds a user-only topic', r.body)
  const after = await settings()
  ok(
    after.support.topics.some(t => t.id === 'newuser' && t.audience === 'user'),
    'the new topic is tagged for users',
    after.support.topics.find(t => t.id === 'newuser'),
  )
  const keptHostRows = hostRows.every(h => after.support.topics.some(t => t.id === h.id))
  ok(keptHostRows, 'host-only topics survive a save from the user page', after.support.topics.map(t => t.id))

  // A page can't write a row for the other side.
  const bad = await save('host', { support: { topics: [...after.support.topics.filter(t => t.audience !== 'user'), { id: 'sneak', title: 'Users only', sub: '', icon: 'help', active: true, audience: 'user' }] } })
  ok(bad.status === 403, 'host page is refused a user-only topic', bad.body)

  // The app gets the audience so it can show its own side.
  const p = await pub()
  const tagged = (p.settings.support.topics || []).every(t => ['both', 'user', 'host'].includes(t.audience))
  ok(tagged, 'every topic the app receives carries an audience', p.settings.support.topics)
  ok(
    (p.settings.support.faqs || []).some(f => f.audience === 'host') && (p.settings.support.faqs || []).some(f => f.audience === 'user'),
    'the app receives both sides of the FAQ and filters locally',
    (p.settings.support.faqs || []).map(f => f.audience),
  )

  await save('user', { support: { topics: userRows } })
}

// ─────────────────────────────────────────────────────────────────────────────
section('Page permissions')
{
  // A sub-admin with only the host page: host rules yes, app-wide settings no.
  await Admin.deleteOne({ email: 'hostonly@rebu.app' })
  await Role.deleteMany({ name: 'IT host settings only' })
  await loadRoles()
  const role = await call('POST', '/admin/admins/roles', admin, {
    name: 'IT host settings only',
    description: 'integration test',
    pages: ['host_settings'],
  })
  ok(role.status === 201, 'a role can be given the host settings page on its own', role.body)
  const made = await call('POST', '/admin/admins', admin, { name: 'Host Only', email: 'hostonly@rebu.app', role: role.body?.role?.key })
  ok(made.status === 201, 'the sub-admin is created', made.body)
  // First sign-in normally asks for a new password; skip that here.
  await Admin.updateOne({ email: 'hostonly@rebu.app' }, { $set: { mustChangePassword: false } })
  const sub = (await call('POST', '/auth/admin/login', null, { email: 'hostonly@rebu.app', password: made.body?.tempPassword })).body?.token
  ok(!!sub, 'the host-only sub-admin can sign in')

  if (sub) {
    const live = getConfig().settings
    const a = await save('host', { hostApply: { ...live.hostApply, minAge: 19 } }, sub)
    ok(a.status === 200, 'host-only admin saves a host rule', a.body)
    const b = await save('platform', { maintenance: true }, sub)
    ok(b.status === 403, 'host-only admin cannot turn on maintenance', b.body)
    const c = await save('user', { features: { gifts: false } }, sub)
    ok(c.status === 403, 'host-only admin cannot change user features', c.body)
    const d = await call('PUT', '/admin/config/settings', sub, { value: getConfig().settings })
    ok(d.status === 403, 'host-only admin cannot save the whole settings document', d.body)
    await save('host', { hostApply: { ...live.hostApply, minAge: 18 } })
    ok(getConfig().settings.maintenance === false, 'maintenance is still off', getConfig().settings.maintenance)
  }
  await Admin.deleteOne({ email: 'hostonly@rebu.app' })
  await Role.deleteMany({ name: 'IT host settings only' })
  await loadRoles()
}

// ─────────────────────────────────────────────────────────────────────────────
section('An unknown scope is not a silent no-op')
{
  const r = await save('everything', { maintenance: true })
  ok(r.status === 404, 'an unknown scope is refused', r.status)
}

console.log(`\n${passed} passed, ${fails} failed`)
await disconnectDb()
process.exit(fails ? 1 : 0)
