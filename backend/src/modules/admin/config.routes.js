import { Router } from 'express'
import { z } from 'zod'
import { ah, parse } from '../../core/http.js'
import { forbidden, notFound } from '../../core/errors.js'
import { requireAdmin } from '../../core/auth.js'
import { toApps } from '../../core/realtime.js'
import { CONFIG_PAGE } from '../admins/permissions.js'
import { Admin } from '../admins/admin.model.js'
import { audit } from '../audit/audit.model.js'
import { getConfig, setConfig } from '../config/config.service.js'
import { CONFIG_KEYS, SUPPORT_AUDIENCES, SUPPORT_ICONS } from '../config/defaults.js'
import { SCOPE_PAGE, SETTINGS_SCOPE, SETTINGS_SCOPES, covers, deepMerge, leafPaths, mergeSupportRows, rowInScope } from '../config/settingsScope.js'
import { ConfigEntry } from '../config/config.model.js'

export const configAdmin = Router()

// ── Schemas ──────────────────────────────────────────────────────────────
const pct = z.number().min(0).max(90)
const int0 = z.number().int().min(0)
const pos = z.number().positive()
const str = (max = 200) => z.string().trim().max(max)
const unique = key => list => new Set(list.map(x => x[key])).size === list.length

const economy = z
  .object({
    coinInr: pos.max(100),
    commission: z.object({ video: pct, voice: pct, chat: pct, gift: pct, ticket: pct, bonus: pct }).strict(),
    agencyCut: pct,
    tdsPct: pct.default(0),
    transferFeePct: pct.default(0),
    withdrawFee: pct.optional(),
    minWithdraw: int0,
    maxWithdrawPerDay: int0,
    payoutTime: str(60).min(1),
    welcomeBonusCoins: int0,
    messageCost: int0,
    newUserCoins: int0,
    minLiveBalance: int0.default(0),
    maxGiftQuantity: z.number().int().min(1).max(999).default(99),
  })
  .strict()
  .refine(e => e.maxWithdrawPerDay >= e.minWithdraw, { message: 'Max per day must be at least the minimum withdrawal', path: ['maxWithdrawPerDay'] })
  .refine(e => e.tdsPct + e.transferFeePct <= 90, { message: 'TDS + Transfer fee together cannot exceed 90%', path: ['transferFeePct'] })
  .transform(e => ({ ...e, withdrawFee: Math.round((e.tdsPct + e.transferFeePct) * 100) / 100 }))

const withdrawal = z
  .object({
    maxPerDay: z.number().int().min(0).max(100), // 0 = no limit
    terms: z
      .array(z.object({ id: z.string().trim().regex(/^[a-z0-9_-]{1,40}$/i), text: str(500).min(2), active: z.boolean() }).strict())
      .max(30)
      .refine(unique('id'), 'Term ids must be unique'),
  })
  .strict()

const coinPacks = z
  .array(
    z.object({
      id: z.string().trim().regex(/^[a-z0-9_-]{1,24}$/i),
      coins: z.number().int().positive(),
      bonus: int0.default(0),
      price: pos,
      tag: str(30).default(''),
      active: z.boolean().default(true),
      firstRecharge: z.boolean().default(false),
    }),
  )
  .max(50)
  .refine(unique('id'), 'Pack ids must be unique')

const gifts = z
  .array(
    z.object({
      key: z.string().trim().regex(/^[a-z0-9_-]{1,32}$/),
      name: str(40).min(1),
      emoji: str(16).default(''),
      image: str(500).optional(),
      animation: str(500).optional(),
      coins: z.number().int().positive(),
      fullScreen: z.boolean().default(false),
      category: str(30).min(1),
      active: z.boolean().default(true),
      order: z.number().int().min(0),
    }),
  )
  .max(200)
  .refine(unique('key'), 'Gift keys must be unique')

const increasing = (list, k) => list.every((x, i) => i === 0 || x[k] > list[i - 1][k])
const hostCategories = z
  .array(
    z
      .object({
        key: z.string().trim().regex(/^[a-z0-9_-]{1,24}$/),
        name: str(30).min(1),
        fromLevel: z.number().int().positive(),
        maxRate: z.number().int().positive(),
        commissionDiscount: pct,
        color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #RRGGBB colour'),
      })
      .strict(),
  )
  .min(1)
  .max(12)
  .refine(unique('key'), 'Category keys must be unique')
  .refine(l => l[0].fromLevel === 1, 'The first category must start at level 1')
  .refine(l => increasing(l, 'fromLevel'), 'Categories must start at increasing levels')
// Levels: gift-coin thresholds. Category, price cap and discount come from the category table.
const hostLevels = z
  .array(z.object({ level: z.number().int().positive(), giftCoins: int0 }).passthrough())
  .min(1)
  .max(200)
  .refine(l => l[0].level === 1 && l[0].giftCoins === 0, 'Level 1 must start at 0 gift coins')
  .refine(l => increasing(l, 'level'), 'Levels must be strictly increasing')
  .refine(l => increasing(l, 'giftCoins'), 'Gift coins must be strictly increasing')
const senderTiers = z
  .array(
    z
      .object({
        key: z.string().trim().regex(/^[a-z0-9_-]{1,24}$/),
        name: str(30).min(1),
        minCoins: int0,
        color: z.union([z.literal(''), z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #RRGGBB colour')]),
      })
      .strict(),
  )
  .min(1)
  .max(20)
  .refine(unique('key'), 'Tier keys must be unique')
  .refine(l => l[0].minCoins === 0, 'The first tier must start at 0 coins')
  .refine(l => increasing(l, 'minCoins'), 'Coin thresholds must be strictly increasing')

const tiers = z
  .array(z.number().int().positive())
  .min(1)
  .max(30)
  .refine(t => t.every((x, i) => i === 0 || x > t[i - 1]), 'Tiers must be sorted and unique')
const rateTiers = z.object({ video: tiers, voice: tiers }).strict()

const perks = z.array(str(80).min(1)).max(20)
const vipTiers = z
  .array(z.object({ level: z.number().int().positive(), name: str(40).min(1), price: pos, days: z.number().int().positive(), active: z.boolean(), perks }).strict())
  .max(10)
  .refine(unique('level'), 'VIP levels must be unique')
const royalClub = z
  .array(z.object({ key: z.string().trim().regex(/^[a-z0-9_-]{1,24}$/), name: str(40).min(1), emoji: str(16), price: pos, coinsBack: int0.optional(), active: z.boolean(), perks }).strict())
  .max(10)
  .refine(unique('key'), 'Tier keys must be unique')

const storeItems = z
  .array(
    z
      .object({
        id: z.string().trim().regex(/^[a-z0-9_-]{1,24}$/i),
        category: z.enum(['frame', 'entry', 'bubble']),
        name: str(40).min(1),
        emoji: str(16),
        price: z.number().int().positive(),
        days: z.number().int().positive().max(365),
        active: z.boolean(),
      })
      .strict(),
  )
  .max(100)
  .refine(unique('id'), 'Item ids must be unique')

const TASK_METRICS = {
  user: ['checkin', 'video_calls', 'greetings', 'gifts_sent', 'profile', 'following', 'recharged'],
  host: ['calls_answered', 'live_minutes', 'earned_inr'],
}
const taskList = metrics =>
  z
    .array(
      z
        .object({
          id: z.string().trim().regex(/^[a-z0-9_-]{1,24}$/i),
          group: z.enum(['Daily', 'Newbie']),
          title: str(60).min(1),
          metric: z.enum(metrics),
          goal: z.number().int().positive(),
          reward: z.number().int().positive(),
          active: z.boolean(),
        })
        .strict(),
    )
    .max(30)
    .refine(unique('id'), 'Task ids must be unique')
const tasks = z.object({ user: taskList(TASK_METRICS.user), host: taskList(TASK_METRICS.host) }).strict()

const families = z
  .object({ createCost: int0, joinReward: int0, maxMembers: z.number().int().min(2).max(10000), levelCoins: z.array(int0).min(1).max(20) })
  .strict()

// ── Invite & refer ───────────────────────────────────────────────────────
// earningPct comes out of the referred host's own share, so it is capped well
// below the agency cut: the two stack on the same money.
const referral = z
  .object({
    enabled: z.boolean(),
    hostSignupBonus: z.number().min(0).max(100000),
    earningPct: z.number().min(0).max(25),
    minHostEarnings: z.number().min(0).max(1000000),
    maxPerReferral: z.number().min(0).max(1000000),
    earningDays: z.number().int().min(0).max(3650),
  })
  .strict()
  .refine(r => r.maxPerReferral === 0 || r.maxPerReferral >= r.hostSignupBonus, {
    message: 'The cap must be at least the signup bonus, or 0 for no cap',
    path: ['maxPerReferral'],
  })

const diamondsPerCoin = z.number().int().min(1).max(100)

// ── Help & support (both settings pages → Help & support) ────────────────
// Complaint topics the app lists, and the FAQ. Both may be empty: the app then
// hides that section rather than showing an empty card.
const listId = z.string().trim().regex(/^[a-z0-9_-]{1,24}$/i)
// `audience` decides which app shows the row, and which settings page owns it.
const audience = z.enum(SUPPORT_AUDIENCES).default('both')
const supportTopics = z
  .array(z.object({ id: listId, title: str(40).min(1), sub: str(80).default(''), icon: z.enum(SUPPORT_ICONS).default('help'), active: z.boolean().default(true), audience }).strict())
  .max(40)
  .refine(unique('id'), 'Topic ids must be unique')
const supportFaqs = z
  .array(z.object({ id: listId, q: str(140).min(2), a: str(1200).min(2), active: z.boolean().default(true), audience }).strict())
  .max(120)
  .refine(unique('id'), 'FAQ ids must be unique')
const supportSchema = z
  .object({
    email: z.union([z.literal(''), z.string().email()]),
    whatsapp: str(20),
    hours: str(60),
    note: str(200).default(''),
    topics: supportTopics.default([]),
    faqs: supportFaqs.default([]),
  })
  .strict()

const version = z.string().trim().regex(/^\d+\.\d+\.\d+$/, 'Use x.y.z')
const settings = z
  .object({
    maintenance: z.boolean(),
    maintenanceMessage: str(300),
    minVersion: z.object({ android: version, ios: version }).strict(),
    latestVersion: z.object({ android: version, ios: version }).strict(),
    forceUpdate: z.boolean(),
    login: z.record(z.string(), z.boolean()),
    otp: z
      .object({
        provider: str(40).min(1),
        length: z.number().int().min(4).max(8),
        expirySecs: z.number().int().min(30).max(3600),
        resendSecs: z.number().int().min(10).max(600),
        // Reviewer / test logins: these numbers (one, or up to 10 separated by commas) always accept testOtp (no SMS).
        testNumber: z
          .union([z.literal(''), z.string().trim().regex(/^[6-9]\d{9}(\s*,\s*[6-9]\d{9}){0,9}$/, '10-digit mobile numbers, separated by commas (up to 10)')])
          .optional(),
        testOtp: z.union([z.literal(''), z.string().regex(/^\d{4,8}$/, '4–8 digits')]).optional(),
        // Test mode: new numbers sign up with this code instead of an SMS. Empty = off.
        fixedCode: z.union([z.literal(''), z.string().regex(/^\d{4,8}$/, '4–8 digits')]).optional(),
      })
      .strict(),
    features: z.record(z.string(), z.boolean()),
    hostApply: z
      .object({ minAge: z.number().int().min(18).max(99), womenOnly: z.boolean().default(false), womenOnlyMigrated: z.boolean().optional().default(true), liveWomenOnly: z.boolean().default(true), autoApprove: z.boolean(), requireSelfie: z.boolean(), requireId: z.boolean(), idTypes: z.array(str(40).min(1)).min(1), whatsapp: z.union([z.literal(''), z.string().trim().regex(/^\+?\d[\d\s-]{8,16}$/, 'A phone number with country code, e.g. +91 98765 43210')]).optional().default(''), editApproval: z.boolean().optional().default(true) })
      .strict(),
    moderation: z
      .object({
        autoFlagKeywords: z.array(str(60).min(1)).max(500),
        blockContactSharing: z.boolean(),
        maxReportsBeforeAutoSuspend: z.number().int().min(0).max(1000), // 0 = off
        liveRecordingForReview: z.boolean(),
      })
      .strict(),
    limits: z
      .object({
        maxGuestsInLive: z.number().int().min(0).max(20),
        maxRoomSeats: z.number().int().min(1).max(50),
        ringTimeoutSecs: z.number().int().min(10).max(120),
        freeMessagesPerDay: int0,
        maxCallsAtOnce: z.number().int().min(1).max(4).default(2),
      })
      .strict(),
    support: supportSchema,
  })
  .strict()
  .refine(s => s.otp.resendSecs < s.otp.expirySecs, { message: 'Resend wait must be shorter than expiry', path: ['otp', 'resendSecs'] })

const SCHEMAS = { economy, withdrawal, coinPacks, gifts, hostCategories, hostLevels, senderTiers, rateTiers, vipTiers, royalClub, storeItems, tasks, families, diamondsPerCoin, referral, settings }

// ── Diff summary for the audit log ───────────────────────────────────────
const keyOf = x => (x && typeof x === 'object' ? x.id ?? x.key ?? x.level : undefined)
function flatten(v, path, out) {
  if (Array.isArray(v) && v.length && v.every(x => keyOf(x) !== undefined)) {
    for (const x of v) flatten(x, `${path}[${keyOf(x)}]`, out)
    out.set(`${path}#order`, JSON.stringify(v.map(keyOf)))
  } else if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, x] of Object.entries(v)) flatten(x, path ? `${path}.${k}` : k, out)
  } else out.set(path, JSON.stringify(v))
  return out
}
const short = s => (s === undefined ? '∅' : s.length > 40 ? `${s.slice(0, 37)}…` : s)
export function diffSummary(before, after) {
  const a = flatten(before, '', new Map())
  const b = flatten(after, '', new Map())
  const changes = []
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    if (a.get(k) !== b.get(k) && !k.endsWith('#order')) changes.push(`${k}: ${short(a.get(k))} → ${short(b.get(k))}`)
  }
  if (!changes.length && [...a.keys()].some(k => k.endsWith('#order') && a.get(k) !== b.get(k))) changes.push('reordered')
  return { changes, text: changes.length ? changes.slice(0, 6).join(', ') + (changes.length > 6 ? ` +${changes.length - 6} more` : '') : 'no changes' }
}

// ── Routes ───────────────────────────────────────────────────────────────
// Every admin page reads config (prices, levels, flags), so GET only needs a session.
configAdmin.get(
  '/',
  requireAdmin(Admin),
  ah(async (req, res) => {
    const meta = await ConfigEntry.find({}, { key: 1, updatedBy: 1, updatedAt: 1 }).lean()
    res.json({ config: getConfig(), meta: Object.fromEntries(meta.map(m => [m.key, { updatedBy: m.updatedBy, updatedAt: m.updatedAt }])) })
  }),
)

// ── Scoped settings writes (the two App settings pages) ──────────────────
// The panel has one settings page for the user app and platform, and one for
// hosts. Both edit the single `settings` row, so each PUT names its scope and
// may only touch that scope's fields (modules/config/settingsScope.js). The
// patch is merged onto the live settings and the WHOLE result is validated, so
// the stored document always satisfies the same schema as a full save.
const SUPPORT_LISTS = ['topics', 'faqs']

/** The paths a patch would write, rejected unless all sit inside the scope. */
function outOfScope(patch, scope) {
  const allowed = SETTINGS_SCOPE[scope]
  return leafPaths(patch).filter(path => !covers(allowed, path))
}

/**
 * Support rows arrive as just the rows for this page's audience, so merge them
 * back over the live list instead of replacing it. A page may only send rows
 * its own side shows: the host page can't create or retag a user-only topic.
 */
function applySupport(patch, live, scope) {
  if (!patch.support) return patch
  const support = { ...patch.support }
  for (const list of SUPPORT_LISTS) {
    const rows = support[list]
    if (!Array.isArray(rows)) continue
    const stray = rows.filter(r => !rowInScope(r, scope))
    if (stray.length) {
      throw forbidden(`Help & support ${list} on this page can only hold rows for ${scope === 'host' ? 'hosts' : 'users'}: check ${stray.map(r => r.id).join(', ')}`)
    }
    support[list] = mergeSupportRows(live.support?.[list], rows, scope)
  }
  return { ...patch, support }
}

configAdmin.put(
  '/settings/:scope',
  requireAdmin(Admin),
  ah(async (req, res) => {
    const { scope } = req.params
    if (!SETTINGS_SCOPES.includes(scope)) throw notFound('Settings scope')
    if (!req.admin.can(SCOPE_PAGE[scope])) throw forbidden()

    const raw = req.body && typeof req.body === 'object' && !Array.isArray(req.body) && 'value' in req.body ? req.body.value : req.body
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw notFound('Settings patch')

    const stray = outOfScope(raw, scope)
    if (stray.length) throw forbidden(`These settings aren't editable on this page: ${stray.join(', ')}`)

    const before = getConfig().settings
    // Scope writes only ever PATCH, so two admins on the two pages can save at
    // the same time without one dropping the other half of `features`.
    const value = parse(settings, deepMerge(structuredClone(before), applySupport(raw, before, scope)))
    const diff = diffSummary(before, value)
    const saved = await setConfig('settings', value, req.admin.name)
    await audit(req, `Updated ${scope} app settings: ${diff.text}`, 'settings', { scope, changes: diff.changes.slice(0, 50) })
    toApps('config:update', { key: 'settings' })
    res.json({ key: 'settings', scope, value: saved, changes: diff.changes })
  }),
)

configAdmin.put(
  '/:key',
  requireAdmin(Admin),
  ah(async (req, res) => {
    const { key } = req.params
    if (!CONFIG_KEYS.includes(key) || !SCHEMAS[key]) throw notFound('Config key')
    if (!CONFIG_PAGE[key] || !req.admin.can(CONFIG_PAGE[key])) throw forbidden()
    // Accept either the raw value or { value }.
    const raw = req.body && typeof req.body === 'object' && !Array.isArray(req.body) && 'value' in req.body ? req.body.value : req.body
    const value = parse(SCHEMAS[key], raw)
    const before = getConfig()[key]
    const diff = diffSummary(before, value)
    const saved = await setConfig(key, value, req.admin.name)
    await audit(req, `Updated ${key}: ${diff.text}`, key, { changes: diff.changes.slice(0, 50) })
    // Open apps re-read GET /config, so prices, gifts and switches change without a restart.
    toApps('config:update', { key })
    res.json({ key, value: saved, changes: diff.changes })
  }),
)
