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
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true },
    gender: { type: String, enum: ['Female', 'Male', 'Other'], required: true },
    dob: { type: Date, required: true },
    languages: [String],
    bio: String,
    photos: { type: [String], validate: v => v.length >= 1 },
    selfie: String,
    faceMatch: Number, // 0-100 from the face-match provider (null until checked)
    id: { type: { type: String }, last4: String, photo: String },
    agencyCode: String,
    rates: { video: Number, voice: Number },
    // 'app' = in-app form; 'link' = web form from a registration link an admin sent on WhatsApp;
    // 'whatsapp' = details checked on WhatsApp and registered directly by an admin.
    source: { type: String, enum: ['app', 'link', 'whatsapp'], default: 'app' },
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
  },
  { timestamps: true },
)

export const PayoutMethod = mongoose.model('PayoutMethod', payoutMethodSchema)
