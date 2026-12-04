import { Router } from 'express'
import crypto from 'node:crypto'
import { z } from 'zod'
import { ah, parse, paging, paged } from '../../core/http.js'
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js'
import { allowRead, requireAdmin } from '../../core/auth.js'
import { Admin, Role, loadRoles, pagesOf, roleNameOf } from '../admins/admin.model.js'
import { ASSIGNABLE_PAGES, PAGES, SUPER_ADMIN } from '../admins/permissions.js'
import { AuditLog, audit } from '../audit/audit.model.js'
import { rx, withId } from './admin.util.js'

// ── Sub-admins & roles (the "Sub-admins & roles" page) ───────────────────
export const adminsAdmin = Router()
adminsAdmin.use(requireAdmin(Admin))
// The audit log page reads the admin list for its filter; everything else needs this page.
adminsAdmin.get('/', allowRead(['audit'], ['admins']))
const superOnly = (req, res, next) => next(req.admin?.role === SUPER_ADMIN ? undefined : forbidden('Only a super admin can manage sub-admins and roles.'))
adminsAdmin.use((req, res, next) => (req.pageOk ? next() : superOnly(req, res, next)))

const tempPassword = () => crypto.randomBytes(9).toString('base64url')
const roleName = async key => (key === SUPER_ADMIN ? 'Super admin' : (await Role.findOne({ key }, { name: 1 }).lean())?.name || key)
async function roleExists(key) {
  if (key === SUPER_ADMIN || (await Role.exists({ key }))) return
  throw badRequest('That role doesn’t exist.')
}
const roleKey = z.string().trim().min(1).max(60)

/** Load a target admin; you can't change your own account from here. */
async function target(req) {
  if (String(req.admin._id) === req.params.id) throw forbidden('You can’t change your own admin account here.')
  const a = await Admin.findById(req.params.id)
  if (!a) throw notFound('Admin')
  return a
}

/** Throws unless another active super admin remains after `a` stops being one. */
async function keepOneSuper(a) {
  if (a.role !== SUPER_ADMIN || a.status !== 'active') return
  const others = await Admin.countDocuments({ _id: { $ne: a._id }, role: SUPER_ADMIN, status: 'active' })
  if (!others) throw conflict('There must always be at least one active super admin.', 'last_super_admin')
}

/** Roles for the page: the super admin first, then the editable ones. */
async function roleList() {
  const [roles, counts] = await Promise.all([Role.find().sort({ createdAt: 1 }).lean(), Admin.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }])])
  const n = Object.fromEntries(counts.map(c => [c._id, c.n]))
  return [
    { id: SUPER_ADMIN, key: SUPER_ADMIN, name: 'Super admin', description: 'Full access to every page, including sub-admins and roles. Can’t be edited.', pages: '*', builtIn: true, admins: n[SUPER_ADMIN] || 0 },
    ...roles.map(r => ({ ...withId(r), builtIn: false, admins: n[r.key] || 0 })),
  ]
}

adminsAdmin.get(
  '/',
  ah(async (req, res) => {
    const rows = await Admin.find({}, { passwordHash: 0 }).sort({ createdAt: 1 }).lean()
    const items = rows.map(r => ({ ...withId(r), pages: pagesOf(r.role), roleName: roleNameOf(r.role) }))
    // The audit page only needs names; the roles stay on the sub-admins page.
    if (req.admin.role !== SUPER_ADMIN) return res.json({ items: items.map(({ id, name, avatar, role }) => ({ id, name, avatar, role })), total: items.length })
    res.json({ items, total: items.length, roles: await roleList(), pages: PAGES, assignable: ASSIGNABLE_PAGES })
  }),
)

adminsAdmin.post(
  '/',
  ah(async (req, res) => {
    const b = parse(z.object({ name: z.string().trim().min(2).max(60), email: z.string().trim().toLowerCase().email(), role: roleKey }).strict(), req.body)
    await roleExists(b.role)
    if (await Admin.exists({ email: b.email })) throw conflict('An admin with that email already exists.', 'duplicate')
    // Shown once; only the hash is stored. They're asked to change it at first sign-in.
    const pw = tempPassword()
    const a = await Admin.create({ ...b, passwordHash: await Admin.hash(pw), mustChangePassword: true })
    await audit(req, `Added sub-admin ${a.name} (${await roleName(a.role)})`, a._id)
    res.status(201).json({ admin: a.toJSON(), tempPassword: pw })
  }),
)

adminsAdmin.patch(
  '/:id',
  ah(async (req, res) => {
    const { role } = parse(z.object({ role: roleKey }).strict(), req.body)
    await roleExists(role)
    const a = await target(req)
    if (a.role === role) return res.json({ admin: a.toJSON() })
    if (role !== SUPER_ADMIN) await keepOneSuper(a)
    const from = await roleName(a.role)
    a.role = role
    await a.save()
    await audit(req, `Changed role ${from} → ${await roleName(role)} for ${a.name}`, a._id)
    res.json({ admin: a.toJSON() })
  }),
)

adminsAdmin.post(
  '/:id/status',
  ah(async (req, res) => {
    const { status } = parse(z.object({ status: z.enum(['active', 'disabled']) }), req.body)
    const a = await target(req)
    if (status === 'disabled') await keepOneSuper(a)
    a.status = status
    await a.save()
    await audit(req, `${status === 'active' ? 'Turned on' : 'Turned off'} admin ${a.name}`, a._id)
    res.json({ admin: a.toJSON() })
  }),
)

adminsAdmin.post(
  '/:id/reset-password',
  ah(async (req, res) => {
    const a = await target(req)
    const pw = tempPassword()
    a.passwordHash = await Admin.hash(pw)
    a.mustChangePassword = true
    await a.save()
    await audit(req, `Reset the password of ${a.name}`, a._id)
    res.json({ admin: a.toJSON(), tempPassword: pw })
  }),
)

adminsAdmin.delete(
  '/:id',
  ah(async (req, res) => {
    const a = await target(req)
    await keepOneSuper(a)
    await a.deleteOne()
    await audit(req, `Removed admin ${a.name} (${await roleName(a.role)})`, a._id)
    res.json({ ok: true })
  }),
)

// ── Roles ────────────────────────────────────────────────────────────────
// Routers match in order: these paths start with /roles, so they're defined on
// their own router (mounted before /:id routes would swallow them).
export const rolesAdmin = Router()
rolesAdmin.use(requireAdmin(Admin), superOnly)

const roleBody = z
  .object({
    name: z.string().trim().min(2).max(40),
    description: z.string().trim().max(200).default(''),
    pages: z.array(z.enum(ASSIGNABLE_PAGES)).min(1, 'Pick at least one page.'),
  })
  .strict()
const pagesText = pages => pages.map(p => PAGES[p]).join(', ')
async function uniqueName(name, exceptId) {
  const clash = await Role.findOne({ name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), ...(exceptId ? { _id: { $ne: exceptId } } : {}) }).lean()
  if (clash || /^super ?admin$/i.test(name)) throw conflict('A role with that name already exists.', 'duplicate')
}

rolesAdmin.get(
  '/',
  ah(async (req, res) => res.json({ items: await roleList(), pages: PAGES, assignable: ASSIGNABLE_PAGES })),
)

rolesAdmin.post(
  '/',
  ah(async (req, res) => {
    const b = parse(roleBody, req.body)
    await uniqueName(b.name)
    const pages = [...new Set(b.pages)]
    const base = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'role'
    let key = base
    for (let i = 2; key === SUPER_ADMIN || (await Role.exists({ key })); i++) key = `${base}_${i}`
    const r = await Role.create({ ...b, pages, key })
    await loadRoles()
    await audit(req, `Created role ${r.name}: ${pagesText(pages)}`, r.key)
    res.status(201).json({ role: r.toJSON() })
  }),
)

rolesAdmin.patch(
  '/:id',
  ah(async (req, res) => {
    const b = parse(roleBody, req.body)
    const r = await Role.findById(req.params.id).catch(() => null)
    if (!r) throw notFound('Role')
    await uniqueName(b.name, r._id)
    const before = new Set(r.pages)
    const pages = [...new Set(b.pages)]
    const added = pages.filter(p => !before.has(p)), removed = r.pages.filter(p => !pages.includes(p))
    Object.assign(r, { name: b.name, description: b.description, pages })
    await r.save()
    await loadRoles()
    const what = [added.length ? `added ${pagesText(added)}` : '', removed.length ? `removed ${pagesText(removed)}` : ''].filter(Boolean).join('; ')
    await audit(req, `Updated role ${r.name}${what ? `: ${what}` : ''}`, r.key)
    res.json({ role: r.toJSON() })
  }),
)

rolesAdmin.delete(
  '/:id',
  ah(async (req, res) => {
    const r = await Role.findById(req.params.id).catch(() => null)
    if (!r) throw notFound('Role')
    const n = await Admin.countDocuments({ role: r.key })
    if (n) throw conflict(`${n} admin${n === 1 ? ' has' : 's have'} this role. Give them another role first.`, 'role_in_use')
    await r.deleteOne()
    await loadRoles()
    await audit(req, `Deleted role ${r.name}`, r.key)
    res.json({ ok: true })
  }),
)

// ── Audit log ────────────────────────────────────────────────────────────
export const auditAdmin = Router()
auditAdmin.use(requireAdmin(Admin, 'audit'))

auditAdmin.get(
  '/',
  ah(async (req, res) => {
    const q = req.query
    const pg = paging(q)
    const f = {}
    if (q.admin && q.admin !== 'all') f[/^[a-f\d]{24}$/i.test(q.admin) ? 'admin' : 'adminName'] = q.admin
    const range = {}
    if (q.days) range.$gte = new Date(Date.now() - Number(q.days) * 24 * 3600 * 1000)
    if (q.from) range.$gte = new Date(q.from)
    if (q.to) range.$lte = new Date(q.to)
    if (Object.values(range).some(d => Number.isNaN(d.getTime()))) throw badRequest('Invalid date')
    if (Object.keys(range).length) f.createdAt = range
    if (q.target) f.target = String(q.target)
    if (q.q) f.$or = [{ action: rx(q.q) }, { target: rx(q.q) }, { adminName: rx(q.q) }]
    const [rows, total, admins] = await Promise.all([
      AuditLog.find(f).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
      AuditLog.countDocuments(f),
      AuditLog.distinct('adminName'),
    ])
    res.json({ ...paged(rows.map(r => ({ ...withId(r), ts: r.createdAt, admin: r.adminName, adminId: r.admin ? String(r.admin) : null })), total, pg), admins })
  }),
)
