// Mirror of backend/src/modules/config/settingsScope.js. The server is the
// authority — it refuses a patch that reaches outside its scope — but the panel
// needs the same map to know which PUT a changed field belongs to.
//
// Keep both files in step when adding a setting. The server asserts at startup
// that every setting is on exactly one page, so a missed field fails the boot.
export const SETTINGS_SCOPE = {
  platform: [
    'maintenance',
    'maintenanceMessage',
    'minVersion',
    'latestVersion',
    'forceUpdate',
    'login',
    'otp',
    'moderation',
    'features.screenshotBlock',
    'support.email',
    'support.whatsapp',
    'support.hours',
    'support.note',
  ],
  user: [
    'features.festivalGifts',
    'features.randomCall',
    'features.gifts',
    'features.chat',
    'features.moments',
    'limits.freeMessagesPerDay',
    'support.topics',
    'support.faqs',
  ],
  host: [
    'features.goLive',
    'features.premiumLive',
    'features.rooms',
    'features.hostApplications',
    'features.agencies',
    'hostApply',
    'limits.maxGuestsInLive',
    'limits.maxRoomSeats',
    'limits.ringTimeoutSecs',
    'limits.maxCallsAtOnce',
    'support.topics',
    'support.faqs',
  ],
}

const covers = (allowed, path) => allowed.some(a => path === a || path.startsWith(`${a}.`))

/**
 * Which PUT a path is saved with. The support lists belong to both pages, so
 * the page passes its own audience ('user' or 'host') as the tie-breaker.
 */
export function scopeOf(path, audience) {
  if (audience && covers(['support.topics', 'support.faqs'], path)) return audience
  for (const [scope, paths] of Object.entries(SETTINGS_SCOPE)) if (covers(paths, path)) return scope
  return null
}

/** 'both' unless a support row says otherwise. */
export const audienceOf = row => row?.audience || 'both'

/** Is this support row shown to `audience`'s side of the app? */
export const rowInAudience = (row, audience) => {
  const a = audienceOf(row)
  return a === 'both' || a === audience
}

export const AUDIENCE_OPTIONS = [
  { value: 'both', label: 'Users & hosts' },
  { value: 'user', label: 'Users only' },
  { value: 'host', label: 'Hosts only' },
]
