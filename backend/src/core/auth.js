import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { forbidden, unauthorized } from './errors.js'

// Three token kinds share one secret but never each other's routes: `kind`
// is checked on every request.
export const signUserToken = user =>
  jwt.sign({ sub: String(user._id), kind: 'user' }, env.jwtSecret, { expiresIn: env.jwtExpiresIn })

export const signAdminToken = admin =>
  jwt.sign({ sub: String(admin._id), kind: 'admin', role: admin.role }, env.jwtSecret, { expiresIn: env.adminJwtExpiresIn })

export function verifyToken(token, kind) {
  try {
    const p = jwt.verify(token, env.jwtSecret)
    if (p.kind !== kind) throw new Error('wrong kind')
    return p
  } catch {
    throw unauthorized()
  }
}

const bearer = req => {
  const h = req.headers.authorization || ''
  return h.startsWith('Bearer ') ? h.slice(7) : null
}

// The signup kind covers the few minutes between "this phone passed OTP" and
// "this phone has an account". It names a phone number, never a user, so it
// opens only the /signup routes: pick a role, upload the application photos,
// and either create a user account or file a host application. Short-lived,
// because a leaked one must not be worth anything.
export const SIGNUP_TOKEN_TTL = '45m'
export const signSignupToken = phone => jwt.sign({ phone, kind: 'signup' }, env.jwtSecret, { expiresIn: SIGNUP_TOKEN_TTL })

/** Loads req.phone from a signup token, or 401s. */
export function requireSignup(req, res, next) {
  try {
    const { phone } = verifyToken(bearer(req), 'signup')
    if (!phone) throw unauthorized()
    req.phone = phone
    next()
  } catch (e) {
    next(e)
  }
}

/**
 * Throws 403 for banned or suspended accounts. A suspension whose time is up is
 * lifted here (host block included), so she's back in lists without an admin.
 */
export async function assertNotBlocked(user) {
  if (user.status === 'banned') throw forbidden('This account has been banned.')
  if (user.status !== 'suspended') return
  if (!user.suspendedUntil || user.suspendedUntil > new Date()) throw forbidden('This account is suspended.')
  const host = user.host?.status === 'suspended' ? { 'host.status': 'active' } : {}
  await user.constructor.updateOne(
    { _id: user._id, status: 'suspended', suspendedUntil: user.suspendedUntil },
    { $set: { status: 'active', statusReason: '', suspendedUntil: null, ...host } },
  )
  user.status = 'active'
  user.statusReason = ''
  user.suspendedUntil = null
  if (host['host.status']) user.host.status = 'active'
}

/** Loads req.user (a full User document) or 401s. Blocked accounts get 403. */
export function requireUser(User) {
  return async (req, res, next) => {
    try {
      const token = bearer(req)
      if (!token) throw unauthorized()
      const { sub } = verifyToken(token, 'user')
      const user = await User.findById(sub)
      if (!user) throw unauthorized()
      await assertNotBlocked(user)
      req.user = user
      next()
    } catch (e) {
      next(e)
    }
  }
}

export function requireHost(req, res, next) {
  if (!req.user?.host?.approved) return next(forbidden('Only approved hosts can do this.'))
  if (req.user.host.status !== 'active') return next(forbidden('Your host account is suspended.'))
  next()
}

/**
 * Admin auth + page check. With pages, the admin's role must open at least one
 * of them (admin panel page keys, see modules/admins/permissions.js). With no
 * pages, any signed-in admin passes; add allow() later in the router.
 */
export function requireAdmin(Admin, ...pages) {
  return async (req, res, next) => {
    try {
      const token = bearer(req)
      if (!token) throw unauthorized()
      const { sub } = verifyToken(token, 'admin')
      const admin = await Admin.findById(sub)
      if (!admin || admin.status !== 'active') throw unauthorized()
      // A temporary password (new account or reset) only opens these until it's changed.
      if (admin.mustChangePassword && !/^\/api\/admin\/(me|me\/password)\/?$/.test(req.originalUrl.split('?')[0]) && !(req.method === 'GET' && /^\/api\/admin\/config\/?(\?|$)/.test(req.originalUrl))) {
        throw forbidden('Choose a new password before you continue.')
      }
      await Admin.freshRoles?.()
      if (pages.length && !admin.can(...pages)) throw forbidden()
      req.admin = admin
      next()
    } catch (e) {
      next(e)
    }
  }
}

/**
 * After requireAdmin: the role must open at least one of these pages, unless an
 * earlier allowRead() already let this request through.
 */
export const allow =
  (...pages) =>
  (req, res, next) =>
    next(req.pageOk || req.admin?.can(...pages) ? undefined : forbidden())

/**
 * For a GET that other pages also need: passes (and marks the request, so a later
 * allow() doesn't block it) when the role opens one of `read` or `write`.
 * Anything else falls through to the router's allow().
 */
export const allowRead = (read, write) => (req, res, next) => {
  if (req.method !== 'GET') return next()
  if (!req.admin?.can(...read, ...write)) return next(forbidden())
  req.pageOk = true
  next()
}
