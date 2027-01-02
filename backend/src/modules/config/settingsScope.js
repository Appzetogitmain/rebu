// Which half of the product each app setting belongs to.
//
// `settings` stays ONE config row (apps and ~15 server reads all use
// config.settings.*), but the admin panel edits it as three scopes:
//
//   platform → one app binary, one sign-in: maintenance, versions, login, OTP,
//              moderation. Cannot differ between users and hosts.
//   user     → what a viewer sees and pays for.
//   host     → the host pipeline: applications, going live, call limits.
//
// Kept in step with the `settings` Zod schema in admin/config.routes.js and the
// two settings pages in the admin panel. assertScopesCoverSettings() runs at
// startup so a new field can never be silently left out of both pages.

/** Dotted paths each scope may write. A path covers everything under it. */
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
    // Blocks screenshots on the chat screens for whoever is on them.
    'features.screenshotBlock',
    // The one support address / number REBU answers on.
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

export const SETTINGS_SCOPES = Object.keys(SETTINGS_SCOPE)

/**
 * Paths deliberately editable from more than one scope. The support topic and
 * FAQ lists are one list shared by one ticket flow; each page owns the rows for
 * its own audience (see mergeSupportRows).
 */
export const SHARED_SETTINGS_PATHS = ['support.topics', 'support.faqs']

/** The admin-panel page permission a scope needs (see admins/permissions.js). */
export const SCOPE_PAGE = { platform: 'settings', user: 'settings', host: 'host_settings' }

const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)

/** Leaf paths of an object. Arrays count as leaves: they're replaced whole. */
export function leafPaths(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    if (isPlain(v)) leafPaths(v, path, out)
    else out.push(path)
  }
  return out
}

/** Does `path` sit at or under one of `allowed`? */
export const covers = (allowed, path) => allowed.some(a => path === a || path.startsWith(`${a}.`))

/** Every scope that may write `path`. */
export const scopesFor = path => SETTINGS_SCOPES.filter(s => covers(SETTINGS_SCOPE[s], path))

/**
 * Startup check: every setting belongs to at least one scope, and anything in
 * two is on the shared list. Throws with the offending paths, so adding a field
 * to defaults without placing it on a page fails the boot instead of quietly
 * becoming uneditable.
 */
export function assertScopesCoverSettings(settings) {
  const orphans = []
  const doubled = []
  for (const path of leafPaths(settings)) {
    const scopes = scopesFor(path)
    if (scopes.length === 0) orphans.push(path)
    else if (scopes.length > 1 && !covers(SHARED_SETTINGS_PATHS, path)) doubled.push(`${path} (${scopes.join(', ')})`)
  }
  const problems = [
    orphans.length ? `not on any settings page: ${orphans.join(', ')}` : '',
    doubled.length ? `claimed by two pages: ${doubled.join(', ')}` : '',
  ].filter(Boolean)
  if (problems.length) throw new Error(`settings scopes are out of step — ${problems.join('; ')}. Fix modules/config/settingsScope.js.`)
}

/** Merge `patch` into `base`, recursing through plain objects only. */
export function deepMerge(base, patch) {
  const out = isPlain(base) ? { ...base } : {}
  for (const [k, v] of Object.entries(patch)) out[k] = isPlain(v) && isPlain(out[k]) ? deepMerge(out[k], v) : v
  return out
}

/** 'both' unless a support row says otherwise. */
export const audienceOf = row => row?.audience || 'both'

/** Is this support row shown to `scope`'s side of the app? */
export const rowInScope = (row, scope) => {
  const a = audienceOf(row)
  return a === 'both' || a === scope
}

/**
 * Splice a support list saved from one page back into the live list. The page
 * only ever sends the rows for its own audience, so the other side's rows can't
 * be dropped, reordered away or retagged from the wrong page. Rows marked
 * 'both' belong to both pages, so whichever page saved last sets their order.
 */
export function mergeSupportRows(live, submitted, scope) {
  const mine = new Set(submitted.map(r => r.id))
  const theirs = (live || []).filter(r => !mine.has(r.id) && !rowInScope(r, scope))
  return [...submitted, ...theirs]
}
