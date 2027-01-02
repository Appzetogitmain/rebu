// Host registration links. The company recruits on Instagram with a WhatsApp
// number; when a woman messages it, an admin creates a personal link here and
// sends it to her on WhatsApp. She fills in the web form (rebu.live/join/<token>)
// and the application lands in Host applications for the team to verify and
// approve. Nobody becomes a host from the link alone.
import crypto from 'node:crypto'
import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { z } from 'zod'
import { ah, paged, paging, parse } from '../../core/http.js'
import { ApiError, badRequest, conflict, notFound, rateLimited } from '../../core/errors.js'
import { requireAdmin } from '../../core/auth.js'
import { toAdmins } from '../../core/realtime.js'
import { Admin } from '../admins/admin.model.js'
import { audit } from '../audit/audit.model.js'
import { User } from '../users/user.model.js'
import { getConfig } from '../config/config.service.js'
import { imageUpload } from '../uploads/uploads.routes.js'
import { Agency, HostApplication, HostInvite } from './hosts.models.js'
import { ageOn, applicationFlags, levelCap } from './hosts.service.js'
import { applicationSchema, checkRates } from './host.routes.js'
import { validateCode } from './referral.service.js'

const DAY = 864e5
const MAX_UPLOADS = 15 // photos + selfie + ID, with a few retries

/** open | used | revoked | expired */
const stateOf = inv => (inv.status === 'open' && inv.expiresAt < new Date() ? 'expired' : inv.status)
const maskPhone = p => `+91 ••••••${String(p).slice(-4)}`

const inviteRow = (inv, agency, app) => ({
  id: String(inv._id),
  token: inv.token,
  phone: inv.phone,
  name: inv.name || '',
  note: inv.note || '',
  agency: agency ? { id: String(agency._id), name: agency.name, code: agency.code } : null,
  status: stateOf(inv),
  createdBy: inv.createdBy,
  createdAt: inv.createdAt,
  expiresAt: inv.expiresAt,
  usedAt: inv.usedAt || null,
  applicationId: inv.applicationId ? String(inv.applicationId) : null,
  applicationStatus: app?.status || null,
})

// ---- Admin: create / list / cancel links (Host applications permission) ------
export const invitesAdmin = Router()
invitesAdmin.use(requireAdmin(Admin, 'applications'))

invitesAdmin.get(
  '/',
  ah(async (req, res) => {
    const pg = paging(req.query)
    const now = new Date()
    const f = {}
    const s = req.query.status
    if (s === 'open') Object.assign(f, { status: 'open', expiresAt: { $gte: now } })
    else if (s === 'expired') Object.assign(f, { status: 'open', expiresAt: { $lt: now } })
    else if (s === 'used' || s === 'revoked') f.status = s
    if (req.query.q) f.$or = [{ phone: new RegExp(String(req.query.q).replace(/\D/g, '') || '^$') }, { name: new RegExp(String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }]
    const [rows, total] = await Promise.all([HostInvite.find(f).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(), HostInvite.countDocuments(f)])
    const agencies = new Map((await Agency.find({ _id: { $in: rows.map(r => r.agencyId).filter(Boolean) } }).lean()).map(a => [String(a._id), a]))
    const apps = new Map((await HostApplication.find({ _id: { $in: rows.map(r => r.applicationId).filter(Boolean) } }, { status: 1 }).lean()).map(a => [String(a._id), a]))
    res.json(paged(rows.map(r => inviteRow(r, agencies.get(String(r.agencyId)), apps.get(String(r.applicationId)))), total, pg))
  }),
)

invitesAdmin.post(
  '/',
  ah(async (req, res) => {
    const d = parse(
      z
        .object({
          phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Her 10-digit WhatsApp number (no +91)'),
          name: z.string().trim().max(40).optional().default(''),
          agencyId: z.union([z.literal(''), z.string().regex(/^[a-f\d]{24}$/i)]).optional().nullable(),
          note: z.string().trim().max(300).optional().default(''),
          days: z.number().int().min(1).max(30).optional().default(7),
        })
        .strict(),
      req.body,
    )
    const existing = await User.findOne({ phone: d.phone }, { host: 1 }).lean()
    if (existing?.host?.approved) throw conflict('This number is already a host.', 'already_host')
    let agency = null
    if (d.agencyId) {
      agency = await Agency.findOne({ _id: d.agencyId, status: 'active' }).lean()
      if (!agency) throw badRequest('That agency isn’t active.')
    }
    // One open link per number: a new one replaces the old.
    await HostInvite.updateMany({ phone: d.phone, status: 'open' }, { status: 'revoked' })
    const inv = await HostInvite.create({
      token: crypto.randomBytes(9).toString('base64url'),
      phone: d.phone,
      name: d.name,
      agencyId: agency?._id || null,
      note: d.note,
      createdBy: req.admin.name,
      expiresAt: new Date(Date.now() + d.days * DAY),
    })
    await audit(req, `Created host registration link for ${d.name || 'candidate'} (${d.phone})${agency ? ` · agency ${agency.code}` : ''}`, inv._id)
    res.status(201).json({ invite: inviteRow(inv.toObject(), agency) })
  }),
)

invitesAdmin.post(
  '/:id/revoke',
  ah(async (req, res) => {
    const inv = await HostInvite.findOneAndUpdate({ _id: req.params.id, status: 'open' }, { status: 'revoked' }, { returnDocument: 'after' }).lean()
    if (!inv) throw conflict('Only unused links can be cancelled.')
    await audit(req, `Cancelled host registration link for ${inv.name || 'candidate'} (${inv.phone})`, inv._id)
    res.json({ invite: inviteRow(inv) })
  }),
)

// ---- Public: the web form behind the link --------------------------------------
export const joinRoutes = Router()
const joinLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, handler: rateLimited('attempts') })
joinRoutes.use(joinLimiter)

const GONE = {
  used: 'This link has already been used. If you need to change something, message the REBU team on WhatsApp.',
  revoked: 'This link was cancelled. Ask the REBU team on WhatsApp for a new one.',
  expired: 'This link has expired. Ask the REBU team on WhatsApp for a new one.',
}

async function openInvite(token) {
  const inv = await HostInvite.findOne({ token: String(token || '') })
  if (!inv) throw notFound('Registration link')
  const state = stateOf(inv)
  if (state !== 'open') throw new ApiError(410, `link_${state}`, GONE[state])
  return inv
}

joinRoutes.get(
  '/:token',
  ah(async (req, res) => {
    const inv = await openInvite(req.params.token)
    const { settings, rateTiers } = getConfig()
    const rules = settings.hostApply || {}
    const agency = inv.agencyId ? await Agency.findById(inv.agencyId, { name: 1, code: 1 }).lean() : null
    const cap = levelCap(1)
    res.json({
      name: inv.name || '',
      phone: maskPhone(inv.phone),
      agency: agency ? { name: agency.name, code: agency.code } : null,
      expiresAt: inv.expiresAt,
      rules: { minAge: rules.minAge || 18, womenOnly: rules.womenOnly === true, requireSelfie: !!rules.requireSelfie, requireId: !!rules.requireId, idTypes: rules.idTypes || [] },
      rates: { video: rateTiers.video.filter(r => r <= cap), voice: rateTiers.voice.filter(r => r <= cap) },
    })
  }),
)

// Photo / selfie / ID uploads for this link only (counted, so a link can't be used as free storage).
joinRoutes.post(
  '/:token/upload',
  ah(async (req, res, next) => {
    const inv = await openInvite(req.params.token)
    const r = await HostInvite.updateOne({ _id: inv._id, uploads: { $lt: MAX_UPLOADS } }, { $inc: { uploads: 1 } })
    if (!r.modifiedCount) throw badRequest('Too many uploads on this link. Ask the REBU team for a new link.')
    req.invite = inv
    next()
  }),
  ...imageUpload(req => `invite_${req.invite._id}`),
)

joinRoutes.post(
  '/:token/submit',
  ah(async (req, res) => {
    const inv = await openInvite(req.params.token)
    const { settings } = getConfig()
    const rules = settings.hostApply || {}
    const data = parse(applicationSchema().extend({ city: z.string().trim().min(2).max(60), agencyCode: z.string().trim().toUpperCase().max(20).optional().nullable() }), req.body)
    if (rules.womenOnly === true && data.gender !== 'Female') throw new ApiError(403, 'women_only', 'Hosting on REBU is open to women only.')
    if (ageOn(data.dob) < (rules.minAge || 18)) throw badRequest(`You must be ${rules.minAge || 18} or older to host.`)
    checkRates(data.rates, 1)
    // The admin's agency choice wins over anything typed in the form.
    const agency = inv.agencyId ? await Agency.findById(inv.agencyId, { code: 1 }).lean() : null
    const agencyCode = agency?.code || data.agencyCode || undefined

    let user = await User.findOne({ phone: inv.phone })
    if (user?.host?.approved) throw conflict('This number is already a REBU host. Sign in to the app with it.')
    if (user && (await HostApplication.exists({ user: user._id, status: 'pending' }))) {
      throw conflict('There is already an application under review for this number.')
    }
    const hadAccount = !!user
    if (!user) {
      user = await User.create({ phone: inv.phone, name: data.name, gender: data.gender, dob: data.dob, city: data.city, photos: data.photos, profileDone: true })
    } else {
      // Fill in what her existing account doesn't have; never overwrite her own profile.
      if (!user.name) user.name = data.name
      if (!user.gender) user.gender = data.gender
      if (!user.dob) user.dob = data.dob
      if (!user.city) user.city = data.city
      if (!user.photos?.length) user.photos = data.photos
      user.profileDone = true
      await user.save()
    }
    const flags = await applicationFlags({ agencyCode, bio: data.bio, dob: data.dob })
    if (hadAccount) flags.push('Number already had a REBU account')
    // Claim the link atomically, so a double submit can't create two applications.
    const claimed = await HostInvite.findOneAndUpdate({ _id: inv._id, status: 'open' }, { status: 'used', usedAt: new Date() }, { returnDocument: 'after' })
    if (!claimed) throw new ApiError(410, 'link_used', GONE.used)
    // A referral code typed into the web form counts too; it is bound at approval.
    const referrer = await validateCode(data.referralCode, user._id)
    if (referrer) flags.push('Applied with a referral code')
    const app = await HostApplication.create({ ...data, agencyCode, referralCode: referrer ? data.referralCode : undefined, user: user._id, flags, status: 'pending', source: 'link', inviteId: inv._id })
    await HostInvite.updateOne({ _id: inv._id }, { applicationId: app._id })
    toAdmins('application:new', { id: String(app._id), name: app.name })
    res.status(201).json({ ok: true, phone: maskPhone(inv.phone) })
  }),
)
