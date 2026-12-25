import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import { PAGE_KEYS, STARTER_ROLES, SUPER_ADMIN } from './permissions.js'

// ── Roles: a name and the admin panel pages it opens ─────────────────────
const roleSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    pages: [{ type: String, enum: PAGE_KEYS }],
  },
  { timestamps: true },
)
roleSchema.methods.toJSON = function () {
  const o = this.toObject()
  o.id = String(o._id)
  return o
}
export const Role = mongoose.model('Role', roleSchema)

// Every request checks the admin's role, so roles are kept in memory and
// reloaded after a change (and every 30 s, in case another server changed them).
let roleCache = new Map() // key → { name, pages: Set }
let loadedAt = 0
export async function loadRoles() {
  const rows = await Role.find({}, { key: 1, name: 1, pages: 1 }).lean()
  roleCache = new Map(rows.map(r => [r.key, { name: r.name, pages: new Set(r.pages) }]))
  loadedAt = Date.now()
}
async function freshRoles() {
  if (Date.now() - loadedAt > 30000) await loadRoles()
}
/** The pages a role opens: '*' for the super admin, [] for an unknown role. */
export function pagesOf(role) {
  if (role === SUPER_ADMIN) return '*'
  return [...(roleCache.get(role)?.pages || [])]
}
/** A role's display name. */
export const roleNameOf = role => (role === SUPER_ADMIN ? 'Super admin' : roleCache.get(role)?.name || 'No role')

/** One-time setup: turn the old fixed roles into editable ones. */
export async function ensureStarterRoles() {
  const marks = mongoose.connection.db.collection('migrations')
  if (!(await marks.findOne({ _id: 'roles-v1' }))) {
    for (const r of STARTER_ROLES) await Role.updateOne({ key: r.key }, { $setOnInsert: r }, { upsert: true })
    await marks.updateOne({ _id: 'roles-v1' }, { $set: { at: new Date() } }, { upsert: true })
  }
  await loadRoles()
}

// ── Admins ───────────────────────────────────────────────────────────────
const adminSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, required: true }, // 'super_admin' or a Role key
    status: { type: String, enum: ['active', 'disabled'], default: 'active' },
    // Set when a super admin creates the account or resets its password.
    mustChangePassword: { type: Boolean, default: false },
    avatar: String,
    lastLogin: Date,
    webPush: [String], // browsers that get notifications (admin/adminPush.js)
  },
  { timestamps: true },
)

/** True if this admin can open at least one of these pages. */
adminSchema.methods.can = function (...pages) {
  const p = pagesOf(this.role)
  return p === '*' || pages.some(x => p.includes(x))
}
adminSchema.methods.checkPassword = function (pw) {
  return bcrypt.compare(pw, this.passwordHash)
}
adminSchema.statics.hash = pw => bcrypt.hash(pw, 10)
adminSchema.statics.freshRoles = freshRoles
adminSchema.methods.toJSON = function () {
  const o = this.toObject()
  delete o.passwordHash
  delete o.webPush
  o.id = String(o._id)
  o.pages = pagesOf(o.role)
  o.roleName = roleNameOf(o.role)
  return o
}

export const Admin = mongoose.model('Admin', adminSchema)
