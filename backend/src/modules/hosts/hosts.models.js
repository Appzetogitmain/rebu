import mongoose from 'mongoose'

const { Schema } = mongoose

const agencySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    owner: String,
    phone: String,
    email: String,
    city: String,
    // Two commissions per agency (applied to every user-paid host earning):
    cut: { type: Number, default: 10, min: 0, max: 50 }, // % of the host's share (after REBU commission), taken from the host
    companyPct: { type: Number, default: 0, min: 0, max: 30 }, // % of gross that REBU pays the agency out of its own commission
    rules: { type: String, default: '' }, // shown to the agency's hosts (Host Dashboard → Agency)
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
  },
  { timestamps: true },
)

export const Agency = mongoose.model('Agency', agencySchema)

// Registration link an admin sends a candidate on WhatsApp. One person, one use;
// her login number is fixed to `phone` (the WhatsApp number she messaged from).
const inviteSchema = new Schema(
  {
    token: { type: String, required: true, unique: true },
    phone: { type: String, required: true },
    name: String,
    agencyId: { type: Schema.Types.ObjectId, ref: 'Agency', default: null },
    note: String,
    createdBy: String,
    expiresAt: { type: Date, required: true },
    status: { type: String, enum: ['open', 'used', 'revoked'], default: 'open', index: true },
    uploads: { type: Number, default: 0 },
    usedAt: Date,
    applicationId: { type: Schema.Types.ObjectId, ref: 'HostApplication' },
  },
  { timestamps: true },
)
export const HostInvite = mongoose.model('HostInvite', inviteSchema)

// A host's change to her public profile (name, photos, bio), waiting for an admin.
const profileEditSchema = new Schema(
  {
    host: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: String,
    photos: [String],
    bio: String,
    before: { name: String, photos: [String], bio: String },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    reason: String,
    reviewedBy: String,
    reviewedAt: Date,
  },
  { timestamps: true },
)
export const HostProfileEdit = mongoose.model('HostProfileEdit', profileEditSchema)

const applicationSchema = new Schema(
  {
    // Null until approval for a 'signup' application: someone who picked "Host"
    // right after verifying their number has no REBU account yet, only this
    // record. `phone` is then the only way back to them, so it is always set.
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    phone: { type: String, index: true },
    name: { type: String, required: true },
    gender: { type: String, enum: ['Female', 'Male', 'Other'], required: true },
    dob: { type: Date, required: true },
    languages: [String],
    bio: String,
    photos: { type: [String], validate: v => v.length >= 1 },
    selfie: String,
    faceMatch: Number, // 0-100 from the face-match provider (null until checked)
    id: { type: { type: String }, last4: String, photo: String },
    // PAN is collected alongside Aadhaar in the app form (number only, no photo).
    pan: String,
    agencyCode: String,
    referralCode: String, // typed by the applicant; resolved to a user at approval
    rates: { video: Number, voice: Number },
    // 'app' = in-app form from a signed-in user; 'signup' = in-app form filled in
    // straight after OTP, before any account exists; 'link' = web form from a
    // registration link an admin sent on WhatsApp; 'whatsapp' = details checked
    // on WhatsApp and registered directly by an admin.
    source: { type: String, enum: ['app', 'signup', 'link', 'whatsapp'], default: 'app' },
    inviteId: { type: Schema.Types.ObjectId, ref: 'HostInvite' },
    city: String,
    notes: String, // admin-only (WhatsApp registrations)
    idVerifiedBy: String,
    flags: [String],
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    reasons: [String],
    reviewedBy: String,
    reviewedAt: Date,
  },
  // `id` is the ID-document path above, so Mongoose's `id` virtual must be off.
  { timestamps: true, id: false },
)

// One number, one application waiting at a time — whichever route it came in by.
// Partial so that decided applications (and the old ones with no phone stored)
// don't collide; a rejected applicant can always submit again.
applicationSchema.index(
  { phone: 1 },
  { unique: true, partialFilterExpression: { status: 'pending', phone: { $type: 'string' } } },
)

/** Every application must name a user, a phone, or both. */
applicationSchema.pre('validate', function () {
  if (!this.user && !this.phone) throw new Error('A host application needs a user or a phone number.')
})

export const HostApplication = mongoose.model('HostApplication', applicationSchema)

// A host's saved bank/UPI accounts (must match the verified name).
const payoutMethodSchema = new Schema(
  {
    host: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['upi', 'bank'], required: true },
    holder: { type: String, required: true },
    upi: String,
    account: String, // full number stored; only last 4 ever returned to the app
    ifsc: String,
    label: String,
    // Created from verified KYC and owned by admins: the host can't edit or delete it.
    managed: { type: Boolean, default: false },
  },
  { timestamps: true },
)

export const PayoutMethod = mongoose.model('PayoutMethod', payoutMethodSchema)

// A host's identity and payout details, checked by an admin once. Until it is
// verified she can't withdraw; after that only an admin can change the account.
const kycSchema = new Schema(
  {
    host: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    aadhaar: {
      name: String, // name as printed on the card
      number: { type: String, select: false }, // full 12 digits — admins only
      last4: String,
      front: String,
      back: String,
    },
    bank: {
      holder: String,
      account: { type: String, select: false }, // full number — admins only
      last4: String,
      ifsc: String,
      bankName: String,
      branch: String,
      passbook: String, // optional photo of a passbook or cancelled cheque
    },
    upi: { type: String, default: '' }, // optional second payout account
    status: { type: String, enum: ['none', 'pending', 'verified', 'rejected'], default: 'none', index: true },
    reason: String, // why it was rejected — shown to the host
    submittedAt: Date,
    reviewedBy: String,
    reviewedAt: Date,
    // Every admin change to the saved details, so a payout can always be traced.
    history: [{ _id: false, at: Date, by: String, action: String, note: String }],
  },
  { timestamps: true },
)

export const HostKyc = mongoose.model('HostKyc', kycSchema)
