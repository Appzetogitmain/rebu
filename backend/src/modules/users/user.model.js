import mongoose from 'mongoose'
import { getConfig } from '../config/config.service.js'
import { isOnline } from '../../core/realtime.js'

/**
 * What a host sees instead of a user's name: `U` + the last 6 of the account
 * id. Hosts browse and talk to users by this code only, so it has to be the
 * same string everywhere it appears (her transaction history, the user list).
 */
export const userCodeOf = id => (id ? `U${String(id).slice(-6).toUpperCase()}` : '')

/** Category of a host level, e.g. { key: 'iron', name: 'Iron', color }. */
export function hostCategoryOf(level) {
  const { hostLevels, hostCategories } = getConfig()
  const key = hostLevels.find(l => l.level === level)?.category || hostCategories[0]?.key
  const c = hostCategories.find(x => x.key === key) || hostCategories[0]
  return c ? { key: c.key, name: c.name, color: c.color } : null
}

/** Sender frame tier for lifetime coins bought (null below the first paid tier). */
export function senderTierOf(coinsBought = 0) {
  const t = [...getConfig().senderTiers].reverse().find(x => coinsBought >= x.minCoins)
  return t && t.minCoins > 0 ? { key: t.key, name: t.name, color: t.color } : null
}

const { Schema } = mongoose

// One account per phone number. Hosts are users with an approved `host` block.
const hostSchema = new Schema(
  {
    approved: { type: Boolean, default: false },
    approvedAt: Date,
    status: { type: String, enum: ['active', 'suspended', 'banned'], default: 'active' },
    level: { type: Number, default: 1 },
    levelOverride: { type: Number, default: null },
    rates: { video: { type: Number, default: 40 }, voice: { type: Number, default: 20 } },
    online: { type: Boolean, default: false }, // = available.video || available.voice
    // The host's two switches: which call types users can start with her.
    available: { video: { type: Boolean, default: true }, voice: { type: Boolean, default: true } },
    busy: { type: Boolean, default: false }, // true when all call slots are taken
    calls: { type: Number, default: 0 }, // ringing + connected calls right now
    // The room her current calls share. Only meaningful while calls > 0.
    callRoom: { channel: String, type: { type: String }, group: Boolean },
    agencyId: { type: Schema.Types.ObjectId, ref: 'Agency', default: null },
    callMinutes: { type: Number, default: 0 },
    giftCoins: { type: Number, default: 0 }, // lifetime gift coins received → level
    rating: { type: Number, default: 5 },
    ratingCount: { type: Number, default: 0 },
    displayName: String,
    photos: [String],
    cover: String, // profile cover photo (Host Dashboard → Host profile)
    agencyJoinedAt: Date,
    // Availability & working schedule (Host Dashboard section 17).
    dnd: { type: Boolean, default: false }, // Do Not Disturb: no calls at all, even when online
    busyMode: { type: Boolean, default: false }, // shows "busy" to users and refuses calls
    liveOn: { type: Boolean, default: true }, // available for live streaming (shown on her profile)
    schedule: {
      enabled: { type: Boolean, default: false },
      days: { type: [Number], default: [1, 2, 3, 4, 5, 6] }, // 0 = Sunday … 6 = Saturday (IST)
      start: { type: String, default: '10:00' }, // HH:MM IST
      end: { type: String, default: '22:00' },
      breakStart: { type: String, default: '' },
      breakEnd: { type: String, default: '' },
      video: { type: Boolean, default: true }, // call types to switch on in working hours
      voice: { type: Boolean, default: true },
      lastState: String, // 'in' | 'out' — last window the sweep applied, so manual changes stick until the next boundary
    },
    autoOfflineMins: { type: Number, default: 0 }, // go offline when the app has been closed this long (0 = never)
    // Admin controls (Admin → Hosts → host page). Locks override her own switches.
    adminOff: {
      video: { type: Boolean, default: false },
      voice: { type: Boolean, default: false },
      live: { type: Boolean, default: false },
    },
    adminOffReason: String,
    commissionPct: { type: Number, default: null, min: 0, max: 90 }, // per-host REBU commission (null = normal rules)
    rankHidden: { type: Boolean, default: false }, // left out of rankings (tests, fraud checks)
    warnings: [{ message: String, by: String, at: Date }], // admin warnings, shown in her Account status
    // Profile edit approval: her last name/photo/bio change waiting for (or refused by) REBU.
    edit: { status: { type: String, enum: ['pending', 'rejected', null], default: null }, reason: String, at: Date },
    languages: [String],
    bio: String,
  },
  { _id: false },
)

const userSchema = new Schema(
  {
    phone: { type: String, required: true, unique: true, index: true },
    fixedOtp: { type: Boolean, default: false },
    email: { type: String, lowercase: true, trim: true },
    name: { type: String, trim: true, default: '' },
    gender: { type: String, enum: ['Female', 'Male', 'Other', null], default: null },
    dob: Date,
    city: String,
    bio: String,
    job: String,
    interests: [String],
    photos: [String],
    profileDone: { type: Boolean, default: false },
    coins: { type: Number, default: 0, min: 0 },
    spent: { type: Number, default: 0 }, // ₹ lifetime purchases
    coinsBought: { type: Number, default: 0 }, // lifetime coins bought (incl. pack bonus) → sender frame
    vip: { level: { type: Number, default: 0 }, until: Date },
    royal: { key: String, until: Date }, // royal club (crowns)
    // Store items in use (item ids from config.storeItems); ownership is in UserItem.
    equipped: { frame: String, entry: String, bubble: String },
    diamonds: { type: Number, default: 0, min: 0 }, // gifts a non-host received in rooms
    familyId: { type: Schema.Types.ObjectId, ref: 'Family', default: null, index: true },
    familyRewarded: { type: Boolean, default: false }, // join reward is once per account
    verified: { type: Boolean, default: false },
    // Blue-tick request: a selfie the safety team compares with the profile photos.
    verification: { status: { type: String, enum: ['none', 'pending', 'rejected'], default: 'none' }, selfie: String, at: Date },
    status: { type: String, enum: ['active', 'suspended', 'banned'], default: 'active', index: true },
    statusReason: String,
    suspendedUntil: Date,
    following: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    followersCount: { type: Number, default: 0 },
    blocked: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    device: { platform: String, pushToken: String, appVersion: String },
    lastActive: Date,
    notes: String, // admin-only
    // Which notifications reach the phone (push). The in-app list always keeps everything.
    notifPrefs: {
      calls: { type: Boolean, default: true },
      live: { type: Boolean, default: true },
      gifts: { type: Boolean, default: true },
      messages: { type: Boolean, default: true },
      wallet: { type: Boolean, default: true },
      bonus: { type: Boolean, default: true },
      agency: { type: Boolean, default: true },
      announcements: { type: Boolean, default: true },
    },
    host: { type: hostSchema, default: () => ({}) },
    // Invite & refer. `code` is this account's own sharable code (the Host ID
    // form: the last 6 of the id), stored so it can be looked up and kept
    // unique. `referredBy` is who invited this account, locked in once.
    referral: {
      code: { type: String, uppercase: true, trim: true },
      referredBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      referredAt: Date,
    },
  },
  { timestamps: true },
)

userSchema.index({ 'host.approved': 1, 'host.online': 1 })
// A referral code must resolve to exactly one account. Only accounts that
// actually hold a code are indexed: `sparse` alone is not enough, because it
// still indexes an explicit null, and every account without a code would then
// collide with the first.
userSchema.index({ 'referral.code': 1 }, { unique: true, partialFilterExpression: { 'referral.code': { $type: 'string' } } })
userSchema.index({ 'referral.referredBy': 1 })

/** What the app may see about itself. */
userSchema.methods.toSelf = function () {
  const o = this.toObject()
  delete o.notes
  delete o.blocked
  delete o.fixedOtp
  o.id = String(o._id)
  o.senderTier = senderTierOf(this.coinsBought)
  return o
}

/** What other users may see. */
userSchema.methods.toPublic = function () {
  const h = this.host?.approved ? this.host : null
  return {
    id: String(this._id),
    name: h?.displayName || this.name,
    photo: (h?.photos?.[0]) || this.photos?.[0] || null,
    photos: h?.photos?.length ? h.photos : this.photos,
    gender: this.gender,
    age: this.dob ? Math.floor((Date.now() - this.dob.getTime()) / (365.25 * 864e5)) : null,
    city: this.city,
    followers: this.followersCount || 0,
    bio: h?.bio || this.bio,
    job: this.job || null,
    interests: this.interests || [],
    verified: this.verified,
    vip: this.vip?.until > new Date() ? this.vip.level || 0 : 0,
    royal: this.royal?.until > new Date() ? this.royal.key : null,
    frame: this.equipped?.frame || null,
    familyId: this.familyId ? String(this.familyId) : null,
    isHost: !!h,
    senderTier: senderTierOf(this.coinsBought),
    host: h
      ? {
          level: h.levelOverride || h.level,
          category: hostCategoryOf(h.levelOverride || h.level),
          rates: h.rates,
          online: h.online && !h.busy && !h.busyMode && !h.dnd,
          // Call types she is taking right now (both false while offline or on Do Not Disturb).
          available: {
            video: !!h.online && !h.dnd && h.available?.video !== false && !h.adminOff?.video,
            voice: !!h.online && !h.dnd && h.available?.voice !== false && !h.adminOff?.voice,
          },
          busy: !!(h.busy || h.busyMode),
          // On a call with a free slot: users can ask to join it ('video' | 'voice').
          onCall: h.calls > 0 && !h.busy && h.callRoom?.group ? h.callRoom.type : null,
          liveOn: h.liveOn !== false,
          rating: h.rating,
          languages: h.languages,
        }
      : null,
  }
}

/**
 * What a host may see about a user: a code, never a name. Built field by field
 * on purpose — a deny-list over `toPublic()` would leak any field added later.
 * Free text the user wrote (bio, job, interests) is left out: a name in a bio
 * would undo the whole thing.
 */
userSchema.methods.toMasked = function () {
  return {
    id: String(this._id),
    code: userCodeOf(this._id),
    photo: this.photos?.[0] || null,
    gender: this.gender,
    age: this.dob ? Math.floor((Date.now() - this.dob.getTime()) / (365.25 * 864e5)) : null,
    city: this.city || null,
    verified: this.verified,
    vip: this.vip?.until > new Date() ? this.vip.level || 0 : 0,
    royal: this.royal?.until > new Date() ? this.royal.key : null,
    frame: this.equipped?.frame || null,
    senderTier: senderTierOf(this.coinsBought),
    online: isOnline(this._id),
    joinedAt: this.createdAt,
    lastActive: this.lastActive || null,
  }
}

export const User = mongoose.model('User', userSchema)
