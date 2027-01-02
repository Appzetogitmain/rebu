import { ConfigEntry } from './config.model.js'
import { CONFIG_KEYS, DEFAULT_CONFIG } from './defaults.js'
import { assertScopesCoverSettings, audienceOf } from './settingsScope.js'

// Config is read on almost every request (prices, commission), so it's
// cached in memory and refreshed whenever an admin saves.
let cache = null

/**
 * Each level row carries its category's key, price cap and commission
 * discount, so code can read one row. Re-derived whenever config changes.
 */
function deriveLevels(cfg) {
  const cats = [...cfg.hostCategories].sort((a, b) => a.fromLevel - b.fromLevel)
  const catOf = level => [...cats].reverse().find(c => level >= c.fromLevel) || cats[0]
  cfg.hostLevels = cfg.hostLevels.map(l => {
    const c = catOf(l.level)
    return { level: l.level, giftCoins: l.giftCoins, category: c.key, maxRate: c.maxRate, commissionDiscount: c.commissionDiscount }
  })
  return cfg
}

export async function loadConfig() {
  const rows = await ConfigEntry.find().lean()
  const out = structuredClone(DEFAULT_CONFIG)
  for (const r of rows) out[r.key] = r.value
  // Old minutes-based levels (before gift levels): replace with the new defaults.
  if (!out.hostLevels?.[0] || out.hostLevels[0].giftCoins === undefined) {
    out.hostLevels = structuredClone(DEFAULT_CONFIG.hostLevels)
    await ConfigEntry.updateOne({ key: 'hostLevels' }, { value: out.hostLevels, updatedBy: 'system' }, { upsert: true })
  }
  // New settings fields get their defaults on servers that saved settings earlier.
  out.settings.limits = { ...DEFAULT_CONFIG.settings.limits, ...out.settings.limits }
  out.settings.hostApply = { ...DEFAULT_CONFIG.settings.hostApply, ...out.settings.hostApply }
  // Hosting used to be women-only. It is open to every gender now (female, male
  // or not defined), so servers that saved the old switch get it turned off
  // once. The marker keeps an admin who turns it back on from being overruled.
  const savedApply = rows.find(r => r.key === 'settings')?.value?.hostApply
  if (savedApply && savedApply.womenOnlyMigrated === undefined) {
    out.settings.hostApply.womenOnly = false
    out.settings.hostApply.womenOnlyMigrated = true
    await ConfigEntry.updateOne({ key: 'settings' }, { value: out.settings, updatedBy: 'system' }, { upsert: true })
  }
  out.settings.support = { ...DEFAULT_CONFIG.settings.support, ...out.settings.support }
  // Topics and questions saved before audiences existed are shown to everyone.
  for (const list of ['topics', 'faqs']) {
    out.settings.support[list] = (out.settings.support[list] || []).map(r => ({ ...r, audience: audienceOf(r) }))
  }
  // Every setting must belong to one of the admin panel's settings pages.
  assertScopesCoverSettings(out.settings)
  out.economy = { ...DEFAULT_CONFIG.economy, ...out.economy }
  out.withdrawal = { ...DEFAULT_CONFIG.withdrawal, ...out.withdrawal }
  // Backfill separate TDS / Transfer fee on servers saved with only withdrawFee.
  const savedEcon = rows.find(r => r.key === 'economy')?.value
  if (savedEcon && savedEcon.tdsPct === undefined && savedEcon.transferFeePct === undefined) {
    out.economy.tdsPct = 0
    out.economy.transferFeePct = Number(savedEcon.withdrawFee ?? DEFAULT_CONFIG.economy.transferFeePct)
  }
  out.economy.withdrawFee = Math.round(((out.economy.tdsPct || 0) + (out.economy.transferFeePct || 0)) * 100) / 100
  // Gifts saved before animations existed get the bundled one for their key.
  const anim = Object.fromEntries(DEFAULT_CONFIG.gifts.map(g => [g.key, g.animation]))
  out.gifts = out.gifts.map(g => (g.animation === undefined && anim[g.key] ? { ...g, animation: anim[g.key] } : g))
  deriveLevels(out)
  // First boot: store the defaults so admins edit real rows.
  const missing = CONFIG_KEYS.filter(k => !rows.some(r => r.key === k))
  if (missing.length) {
    await ConfigEntry.insertMany(missing.map(key => ({ key, value: DEFAULT_CONFIG[key], updatedBy: 'system' })))
  }
  cache = out
  return out
}

export function getConfig() {
  if (!cache) throw new Error('Config not loaded — call loadConfig() at startup')
  return cache
}

export async function setConfig(key, value, by) {
  if (!CONFIG_KEYS.includes(key)) throw new Error(`Unknown config key ${key}`)
  await ConfigEntry.updateOne({ key }, { value, updatedBy: by }, { upsert: true })
  cache = deriveLevels({ ...getConfig(), [key]: value })
  return cache[key]
}

/** Active terms with {min}, {perDay}, {maxAmount} and {payoutTime} filled in from the live rules. */
function withdrawalTerms(c) {
  const inr = n => `₹${Number(n).toLocaleString('en-IN')}`
  const values = {
    min: inr(c.economy.minWithdraw),
    maxAmount: inr(c.economy.maxWithdrawPerDay),
    perDay: c.withdrawal.maxPerDay || 'unlimited',
    payoutTime: c.economy.payoutTime,
  }
  return c.withdrawal.terms
    .filter(t => t.active)
    .map(t => ({ id: t.id, text: t.text.replace(/\{(min|maxAmount|perDay|payoutTime)\}/g, (_, k) => String(values[k])) }))
}

/** The subset the app needs (no moderation keyword lists, no commission). */
export function publicConfig() {
  const c = getConfig()
  const { moderation, ...settings } = c.settings
  return {
    economy: {
      messageCost: c.economy.messageCost,
      coinInr: c.economy.coinInr,
      minWithdraw: c.economy.minWithdraw,
      minLiveBalance: c.economy.minLiveBalance,
      maxGiftQuantity: c.economy.maxGiftQuantity,
      welcomeBonusCoins: c.economy.welcomeBonusCoins,
      tdsPct: c.economy.tdsPct ?? 0,
      transferFeePct: c.economy.transferFeePct ?? c.economy.withdrawFee ?? 0,
      withdrawFee: c.economy.withdrawFee,
      payoutTime: c.economy.payoutTime,
      commission: c.economy.commission, // hosts see their share in the app
      agencyCut: c.economy.agencyCut,
    },
    withdrawal: {
      maxPerDay: c.withdrawal.maxPerDay,
      maxAmountPerDay: c.economy.maxWithdrawPerDay,
      terms: withdrawalTerms(c),
    },
    coinPacks: c.coinPacks.filter(p => p.active),
    // Animations go out as `lottie`. Apps before 1.4.5 fetched every `animation` at
    // startup (~23 MB with the 3D gift set), so they get none and show the emoji effect.
    gifts: c.gifts
      .filter(g => g.active && (g.category !== 'Festival' || c.settings.features?.festivalGifts !== false))
      .sort((a, b) => a.order - b.order)
      .map(({ animation, ...g }) => ({ ...g, lottie: animation || null })),
    hostLevels: c.hostLevels,
    hostCategories: c.hostCategories,
    senderTiers: c.senderTiers.filter(t => t.minCoins > 0),
    rateTiers: c.rateTiers,
    vipTiers: c.vipTiers.filter(t => t.active),
    royalClub: c.royalClub.filter(t => t.active),
    storeItems: c.storeItems.filter(i => i.active),
    families: { createCost: c.families.createCost, joinReward: c.families.joinReward, maxMembers: c.families.maxMembers },
    diamondsPerCoin: c.diamondsPerCoin,
    settings: {
      ...settings,
      // Help & support: only the topics and questions that are switched on. Each
      // row keeps its `audience`, because GET /config is public and cached for
      // every app — the user app and the host dashboard filter their own side
      // (see mobile/src/utils/appSettings.js supportFor).
      support: {
        ...settings.support,
        topics: (settings.support.topics || []).filter(t => t.active),
        faqs: (settings.support.faqs || []).filter(f => f.active),
      },
      // The reviewer login code is a secret: never sent to apps.
      otp: { length: settings.otp.length, expirySecs: settings.otp.expirySecs, resendSecs: settings.otp.resendSecs },
      blockContactSharing: moderation.blockContactSharing,
    },
  }
}
