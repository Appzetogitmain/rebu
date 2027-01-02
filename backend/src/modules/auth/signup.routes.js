// Signing up, between "this phone passed OTP" and "this phone has an account".
//
// A number nobody has used before gets a short-lived signup token from
// /auth/otp/verify and lands here to choose a side:
//
//   user → POST /signup/user  creates the account and signs her in at once.
//   host → POST /signup/host  files a host application and creates NOTHING.
//          There is no account and no way into the app until an admin approves
//          it; approval is what creates the host account (hosts.service.js).
//
// Modelled on the /join web form (hosts/invites.js), which does the same thing
// for a registration link sent on WhatsApp.
import { Router } from 'express'
import { z } from 'zod'
import { ah, parse } from '../../core/http.js'
import { ApiError, badRequest, conflict, forbidden } from '../../core/errors.js'
import { requireSignup, signUserToken } from '../../core/auth.js'
import { toAdmins } from '../../core/realtime.js'
import { User } from '../users/user.model.js'
import { getConfig } from '../config/config.service.js'
import { imageUpload } from '../uploads/uploads.routes.js'
import { HostApplication } from '../hosts/hosts.models.js'
import { ageOn, applicationFlags, approveApplication, levelCap } from '../hosts/hosts.service.js'
import { applicationSchema, checkRates } from '../hosts/host.routes.js'
import { validateCode } from '../hosts/referral.service.js'
import { creditCoins } from '../wallet/economy.service.js'

export const signupRoutes = Router()
signupRoutes.use(requireSignup)

// Photos + selfie + ID, with room for a few retries. Counted per phone so a
// signup token can't be used as free image hosting. A signup token is only
// good for SIGNUP_TOKEN_TTL, so counts older than an hour are dead weight.
const MAX_UPLOADS = 15
const UPLOAD_WINDOW = 3600_000
const uploads = new Map() // phone → { n, at }

function countUpload(phone) {
  const now = Date.now()
  for (const [k, v] of uploads) if (now - v.at > UPLOAD_WINDOW) uploads.delete(k)
  const cur = uploads.get(phone)
  const n = cur && now - cur.at <= UPLOAD_WINDOW ? cur.n : 0
  if (n >= MAX_UPLOADS) return false
  uploads.set(phone, { n: n + 1, at: cur?.at || now })
  return true
}

/** 409 if this number already has an account or an application waiting. */
async function assertFree(phone) {
  const user = await User.findOne({ phone }, { 'host.approved': 1 }).lean()
  if (user) throw conflict('This number already has a REBU account. Sign in with it instead.', 'already_registered')
  if (await HostApplication.exists({ phone, status: 'pending' })) {
    throw conflict('There is already a host application under review for this number.', 'pending_application')
  }
}

/** What the app needs to draw the role chooser and the host form. */
signupRoutes.get(
  '/',
  ah(async (req, res) => {
    const { settings, rateTiers } = getConfig()
    const rules = settings.hostApply || {}
    const cap = levelCap(1)
    res.json({
      phone: req.phone,
      hostApplications: settings.features?.hostApplications !== false,
      rules: {
        minAge: rules.minAge || 18,
        womenOnly: rules.womenOnly === true,
        requireSelfie: !!rules.requireSelfie,
        requireId: !!rules.requireId,
        idTypes: rules.idTypes || [],
        autoApprove: !!rules.autoApprove,
      },
      rates: { video: rateTiers.video.filter(r => r <= cap), voice: rateTiers.voice.filter(r => r <= cap) },
    })
  }),
)

signupRoutes.post(
  '/upload',
  ah(async (req, res, next) => {
    if (!countUpload(req.phone)) throw badRequest('Too many uploads. Request a new code and start again.')
    next()
  }),
  ...imageUpload(req => `signup_${req.phone}`),
)

// ---- Joining as a user --------------------------------------------------

const userSchema = z.object({
  name: z.string().trim().min(2).max(40),
  gender: z.enum(['Female', 'Male', 'Other']),
  dob: z.coerce.date().refine(d => !Number.isNaN(d.getTime()), 'Invalid date'),
  photos: z.array(z.string().trim().url()).min(1).max(6),
  city: z.string().trim().max(60).optional(),
})

signupRoutes.post(
  '/user',
  ah(async (req, res) => {
    const d = parse(userSchema, req.body)
    if (ageOn(d.dob) < 18) throw badRequest('You must be 18 or older to use REBU.')
    await assertFree(req.phone)
    let user
    try {
      user = await User.create({
        phone: req.phone,
        name: d.name,
        gender: d.gender,
        dob: d.dob,
        city: d.city,
        photos: d.photos,
        profileDone: true,
        fixedOtp: !!getConfig().settings.otp.fixedCode,
      })
    } catch (e) {
      // One phone, one account: two taps on Finish at once.
      if (e?.code === 11000) throw conflict('This number already has a REBU account. Sign in with it instead.', 'already_registered')
      throw e
    }
    // The welcome gift used to be paid when OTP verify created the account;
    // it belongs here now, so a host applicant never collects it.
    const gift = getConfig().economy.newUserCoins
    if (gift > 0) await creditCoins(user._id, gift, { type: 'signup_bonus', title: 'Welcome gift' })
    user = await User.findById(user._id)
    toAdmins('user:new', { id: String(user._id) })
    res.status(201).json({ token: signUserToken(user), user: user.toSelf() })
  }),
)

// ---- Applying as a host --------------------------------------------------

signupRoutes.post(
  '/host',
  ah(async (req, res) => {
    const { settings } = getConfig()
    if (settings.features?.hostApplications === false) throw forbidden('Host applications are closed right now.')
    const rules = settings.hostApply || {}
    const data = parse(applicationSchema().extend({ city: z.string().trim().max(60).optional() }), req.body)
    if (rules.womenOnly === true && data.gender !== 'Female') {
      throw new ApiError(403, 'women_only', 'Hosting on REBU is open to women only.')
    }
    if (ageOn(data.dob) < (rules.minAge || 18)) throw badRequest(`You must be ${rules.minAge || 18} or older to host.`)
    checkRates(data.rates, 1)
    await assertFree(req.phone)

    const agencyCode = (settings.features?.agencies !== false && data.agencyCode) || undefined
    const flags = await applicationFlags({ agencyCode, bio: data.bio, dob: data.dob })
    flags.push('Applied at sign-up — no REBU account yet')
    // The referral code is checked now, while a typo can still be fixed, and
    // only bound to an account if and when the application is approved.
    const referrer = await validateCode(data.referralCode, null)
    if (referrer) flags.push('Applied with a referral code')

    let app
    try {
      app = await HostApplication.create({
        ...data,
        agencyCode,
        referralCode: referrer ? data.referralCode : undefined,
        user: null,
        phone: req.phone,
        flags,
        status: 'pending',
        source: 'signup',
      })
    } catch (e) {
      // The one-pending-per-phone index: two taps on Submit at once.
      if (e?.code === 11000) throw conflict('There is already a host application under review for this number.', 'pending_application')
      throw e
    }
    toAdmins('application:new', { id: String(app._id), name: app.name })
    if (rules.autoApprove) app = await approveApplication(app, 'Auto-approve')
    res.status(201).json({ application: statusOut(app) })
  }),
)

/** Where the application stands, for the "under review" screen. */
export const statusOut = a =>
  a && {
    id: String(a._id),
    status: a.status,
    reasons: a.reasons || [],
    name: a.name,
    submittedAt: a.createdAt,
    reviewedAt: a.reviewedAt || null,
    photos: a.photos || [],
  }

signupRoutes.get(
  '/host',
  ah(async (req, res) => {
    const a = await HostApplication.findOne({ phone: req.phone }).sort({ createdAt: -1 })
    res.json({ application: statusOut(a) || null })
  }),
)

// Gives up on hosting and joins as an ordinary user instead: the waiting
// application is withdrawn, so POST /signup/user is free to create the account.
signupRoutes.delete(
  '/host',
  ah(async (req, res) => {
    const a = await HostApplication.findOneAndUpdate(
      { phone: req.phone, user: null, status: 'pending' },
      { status: 'rejected', reasons: ['Withdrawn by the applicant'], reviewedBy: 'Applicant', reviewedAt: new Date() },
      { returnDocument: 'after' },
    )
    if (!a) throw conflict('There is no application waiting for this number.')
    toAdmins('application:withdrawn', { id: String(a._id) })
    res.json({ ok: true })
  }),
)
