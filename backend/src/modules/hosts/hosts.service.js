// Host lifecycle shared by the app and the admin panel: application review,
// levels, agency lookup, and small helpers for day boundaries and masking.
import { User } from '../users/user.model.js'
import { Agency, HostApplication } from './hosts.models.js'
import { getConfig } from '../config/config.service.js'
import { creditCoins, levelForGifts, recordEarning, withTxn } from '../wallet/economy.service.js'
import { ensureCode, payReferrer, resolveCode } from './referral.service.js'
import { toUser } from '../../core/realtime.js'
import { notify } from '../notifications/notifications.js'
import { badRequest, conflict, notFound } from '../../core/errors.js'

const DAY = 864e5
// India-only app: "today" means the IST calendar day, whatever the server TZ.
const IST = 330 * 60000

/** Start of the IST day `daysBack` days ago, as a Date. */
export function istDayStart(daysBack = 0, now = Date.now()) {
  return new Date(Math.floor((now + IST) / DAY) * DAY - IST - daysBack * DAY)
}

/** IST date key (YYYY-MM-DD) for a timestamp. */
export const istDayKey = d => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10)

export const maskAccount = acc => (acc ? `••${String(acc).slice(-4)}` : undefined)

export const ageOn = (dob, now = Date.now()) => (now - new Date(dob).getTime()) / (365.25 * DAY)

/** Effective level: admin override, else by lifetime gift coins received. */
export const hostLevel = host => host?.levelOverride || levelForGifts(host?.giftCoins || 0)

export const levelCap = level => {
  const { hostLevels } = getConfig()
  return (hostLevels.find(l => l.level === level) || hostLevels[0]).maxRate
}

/** Active agency for a code, or null. */
export async function activeAgency(code, session) {
  if (!code) return null
  const a = await Agency.findOne({ code: String(code).trim().toUpperCase() }).session(session || null)
  return a?.status === 'active' ? a : null
}

// Phone-like digit runs, handles, and the usual "move off-platform" words.
const CONTACT_RE = /(\d[\d\s-]{8,}\d)|@|whats\s*app|insta|telegram|snap(chat)?|wa\.me|gmail|paytm|call me on/i

/** Automatic review flags (human-readable, shown as-is in the admin panel). */
export async function applicationFlags({ agencyCode, bio, dob }) {
  const { settings } = getConfig()
  const flags = []
  if (agencyCode) {
    const a = await Agency.findOne({ code: agencyCode.trim().toUpperCase() })
    if (!a) flags.push('Agency code not found')
    else if (a.status !== 'active') flags.push('Agency is suspended')
  }
  const text = bio || ''
  const keywords = settings.moderation?.autoFlagKeywords || []
  if (CONTACT_RE.test(text) || keywords.some(k => text.toLowerCase().includes(k.toLowerCase()))) {
    flags.push('Contact details in bio')
  }
  if (ageOn(dob) < settings.hostApply.minAge + 1) flags.push('Age close to limit — check ID')
  return flags
}

const appId = app => app?._id || app

/** Fill in what an account doesn't have yet; never overwrite her own profile. */
function fillProfile(user, d) {
  if (!user.name) user.name = d.name
  if (!user.gender) user.gender = d.gender
  if (!user.dob) user.dob = d.dob
  if (!user.city) user.city = d.city
  if (!user.photos?.length) user.photos = d.photos
  user.profileDone = true
}

/**
 * The account an application belongs to, created here if it has none. Someone
 * who chose "Host" right after verifying her number has no REBU account while
 * the application waits — approval is what creates it, seeded from her form so
 * she can sign in the moment she is told. `a` is left pointing at the account.
 */
async function applicantUser(a, s) {
  if (a.user) {
    const u = await User.findById(a.user).session(s)
    if (!u) throw notFound('User')
    return u
  }
  if (!a.phone) throw notFound('User')
  let user = await User.findOne({ phone: a.phone }).session(s)
  if (user) {
    // The number picked up an account while the application waited (signed in
    // as a user, or was registered by an admin). One number is one account, so
    // that one becomes the host instead of a second being created.
    fillProfile(user, a)
  } else {
    ;[user] = await User.create(
      [{ phone: a.phone, name: a.name, gender: a.gender, dob: a.dob, city: a.city, photos: a.photos, profileDone: true, fixedOtp: !!getConfig().settings.otp.fixedCode }],
      { session: s },
    )
  }
  a.user = user._id
  await a.save({ session: s })
  return user
}

/**
 * Approve a pending application: makes the user a level-1 host and pays the
 * welcome bonus, all in one transaction. Throws 409 if it isn't pending.
 */
export async function approveApplication(app, reviewerName) {
  const { economy } = getConfig()
  const out = await withTxn(async s => {
    const a = await HostApplication.findOneAndUpdate(
      { _id: appId(app), status: 'pending' },
      { status: 'approved', reasons: [], reviewedBy: reviewerName, reviewedAt: new Date() },
      { returnDocument: 'after', session: s },
    )
    if (!a) throw conflict('This application has already been reviewed.')
    const user = await applicantUser(a, s)
    if (user.host?.approved) throw conflict('This user is already a host.')

    const cap = levelCap(1)
    const agency = await activeAgency(a.agencyCode, s)
    Object.assign(user.host, {
      approved: true,
      approvedAt: new Date(),
      status: 'active',
      level: 1,
      levelOverride: null,
      rates: { video: Math.min(a.rates?.video || 40, cap), voice: Math.min(a.rates?.voice || 20, cap) },
      online: false,
      busy: false,
      displayName: a.name,
      photos: a.photos,
      languages: a.languages,
      bio: a.bio,
      agencyId: agency?._id || null,
    })
    if (!user.gender) user.gender = a.gender
    if (!user.dob) user.dob = a.dob
    await user.save({ session: s })

    if (economy.welcomeBonusCoins > 0) {
      await recordEarning(user._id, { source: 'bonus', coins: economy.welcomeBonusCoins, detail: 'New host welcome bonus' }, s)
    }

    // Invite & refer. She gets her own code now that she is a host, and the
    // code she applied with is locked to her account for good. Binding it here
    // rather than at application means a rejected application pays nobody.
    await ensureCode(user, s)
    const referral = getConfig().referral
    if (referral.enabled && a.referralCode && !user.referral?.referredBy) {
      const referrer = await resolveCode(a.referralCode, user._id, s)
      if (referrer) {
        user.referral = { ...(user.referral?.toObject?.() ?? user.referral ?? {}), referredBy: referrer._id, referredAt: new Date() }
        if (referral.hostSignupBonus > 0) {
          await payReferrer(
            { referrerId: referrer._id, amount: referral.hostSignupBonus, hostId: user._id, hostName: a.name, kind: 'signup', creditCoins },
            s,
          )
        }
      }
    }
    await user.save({ session: s })
    return a
  })
  toUser(out.user, 'host:application', { status: 'approved', reasons: [] })
  notify(out.user, { kind: 'host', title: 'You’re a REBU host! 🎉', body: 'Your application was approved. Go online to start earning.', deeplink: 'rebu://host', push: 'always' })
  return out
}

/**
 * WhatsApp route: the team shared the registration form over WhatsApp,
 * checked the details and ID, and registers her here. Creates the account if
 * this number has none, makes her a level-1 host (same rules and welcome bonus
 * as an approved in-app application) and keeps an approved application record
 * with source 'whatsapp'. ID images stay on WhatsApp; only type + last 4 are kept.
 */
export async function registerHost(d, reviewerName) {
  const { economy, settings } = getConfig()
  const rules = settings.hostApply || {}
  if (rules.womenOnly === true && d.gender !== 'Female') throw badRequest('Only women can be hosts (Host app settings → Who may host → Women only).')
  if (ageOn(d.dob) < (rules.minAge || 18)) throw badRequest(`Hosts must be at least ${rules.minAge || 18}.`)
  const out = await withTxn(async s => {
    let user = await User.findOne({ phone: d.phone }).session(s)
    if (user?.host?.approved) throw conflict('This number is already a host.', 'already_host')
    if (user && (await HostApplication.exists({ user: user._id, status: 'pending' }).session(s))) {
      throw conflict('She has an in-app application waiting. Review it in Host applications instead.', 'pending_application')
    }
    let agency = null
    if (d.agencyId) {
      agency = await Agency.findOne({ _id: d.agencyId, status: 'active' }).session(s)
      if (!agency) throw badRequest('That agency isn’t active.')
    }
    if (!user) {
      ;[user] = await User.create([{ phone: d.phone, name: d.name, gender: d.gender, dob: d.dob, city: d.city, photos: d.photos, profileDone: true }], { session: s })
    } else {
      fillProfile(user, d)
    }
    const [a] = await HostApplication.create(
      [
        {
          user: user._id,
          name: d.name,
          gender: d.gender,
          dob: d.dob,
          languages: d.languages,
          bio: d.bio,
          photos: d.photos,
          id: { type: d.idType, last4: d.idLast4 },
          agencyCode: agency?.code,
          rates: d.rates,
          source: 'whatsapp',
          city: d.city,
          notes: d.notes,
          idVerifiedBy: reviewerName,
          status: 'approved',
          reviewedBy: reviewerName,
          reviewedAt: new Date(),
        },
      ],
      { session: s },
    )
    const cap = levelCap(1)
    Object.assign(user.host, {
      approved: true,
      approvedAt: new Date(),
      status: 'active',
      level: 1,
      levelOverride: null,
      rates: { video: Math.min(d.rates?.video || 40, cap), voice: Math.min(d.rates?.voice || 20, cap) },
      online: false,
      busy: false,
      displayName: d.name,
      photos: d.photos,
      languages: d.languages,
      bio: d.bio,
      agencyId: agency?._id || null,
    })
    await user.save({ session: s })
    if (economy.welcomeBonusCoins > 0) {
      await recordEarning(user._id, { source: 'bonus', coins: economy.welcomeBonusCoins, detail: 'New host welcome bonus' }, s)
    }
    return { app: a, user }
  })
  toUser(out.user._id, 'host:application', { status: 'approved', reasons: [] })
  notify(out.user._id, { kind: 'host', title: 'You’re a REBU host! 🎉', body: 'The REBU team has activated your host account. Go online to start earning.', deeplink: 'rebu://host', push: 'always' })
  return out
}

/** Reject a pending application with reasons the applicant will see. */
export async function rejectApplication(app, reasons, reviewerName) {
  const a = await HostApplication.findOneAndUpdate(
    { _id: appId(app), status: 'pending' },
    { status: 'rejected', reasons: reasons || [], reviewedBy: reviewerName, reviewedAt: new Date() },
    { returnDocument: 'after' },
  )
  if (!a) throw conflict('This application has already been reviewed.')
  // A 'signup' applicant has no account to reach yet: she sees the reasons on
  // the review screen next time she signs in with her number.
  if (a.user) {
    toUser(a.user, 'host:application', { status: 'rejected', reasons: a.reasons })
    notify(a.user, { kind: 'host', title: 'Host application not approved', body: (a.reasons || [])[0] || 'See the details and apply again.', deeplink: 'rebu://host/status', push: 'always' })
  }
  return a
}
