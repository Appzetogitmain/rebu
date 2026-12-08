// Host lifecycle shared by the app and the admin panel: application review,
// levels, agency lookup, and small helpers for day boundaries and masking.
import { User } from '../users/user.model.js'
import { Agency, HostApplication } from './hosts.models.js'
import { getConfig } from '../config/config.service.js'
import { levelForGifts, recordEarning, withTxn } from '../wallet/economy.service.js'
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
    const user = await User.findById(a.user).session(s)
    if (!user) throw notFound('User')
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
  if (rules.womenOnly !== false && d.gender !== 'Female') throw badRequest('Only women can be hosts (App settings → Hosts → Women only).')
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
      // Fill in what her account doesn't have yet; never overwrite her own profile.
      if (!user.name) user.name = d.name
      if (!user.gender) user.gender = d.gender
      if (!user.dob) user.dob = d.dob
      if (!user.city) user.city = d.city
      if (!user.photos?.length) user.photos = d.photos
      user.profileDone = true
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
  toUser(a.user, 'host:application', { status: 'rejected', reasons: a.reasons })
  notify(a.user, { kind: 'host', title: 'Host application not approved', body: (a.reasons || [])[0] || 'See the details and apply again.', deeplink: 'rebu://host/status', push: 'always' })
  return a
}
