// The user list a host browses from the Search tab. Hosts never see a user's
// name here: every row is the account's `U######` code, the same one her
// transaction history already uses.
import { Router } from 'express'
import { z } from 'zod'
import { ah, paged, paging, parse } from '../../core/http.js'
import { onlineIds } from '../../core/realtime.js'
import { User } from '../users/user.model.js'

export const hostUserRoutes = Router()

const SORTS = {
  new: { createdAt: -1, _id: -1 },
  online: { lastActive: -1, _id: -1 },
  all: { lastActive: -1, _id: -1 },
}

// Users (not other hosts) this host may see: both sides unblocked, account live.
const visibleUsers = host => ({
  'host.approved': { $ne: true },
  status: 'active',
  profileDone: true,
  _id: { $nin: [host._id, ...(host.blocked || [])] },
  blocked: { $ne: host._id },
})

/**
 * Search is by code only, never by name. Matching a name would hand the host an
 * oracle — type "Priya", see a hit, and the account is identified — which would
 * undo the masking the rest of this file exists for.
 */
function codeMatch(q) {
  const suffix = q.replace(/^U/i, '').toLowerCase()
  if (!/^[0-9a-f]{1,6}$/.test(suffix)) return null
  // Derived from the id rather than stored, so no backfill is needed. Only a
  // search pays for it; browsing the list uses the normal indexes.
  return { $expr: { $eq: [{ $substrCP: [{ $toString: '$_id' }, 24 - suffix.length, suffix.length], }, suffix] } }
}

/** GET /host/users — newest accounts first by default. */
hostUserRoutes.get(
  '/users',
  ah(async (req, res) => {
    const f = parse(
      z.object({ sort: z.enum(['new', 'online', 'all']).default('new'), q: z.string().trim().max(24).optional() }),
      req.query,
    )
    const p = paging(req.query)
    const q = visibleUsers(req.user)
    if (f.sort === 'online') q._id = { ...q._id, $in: onlineIds() }
    if (f.q) {
      const m = codeMatch(f.q)
      // A query that can't be a code matches nobody, rather than everybody.
      if (!m) return res.json(paged([], 0, p))
      Object.assign(q, m)
    }
    const [items, total] = await Promise.all([
      User.find(q).sort(SORTS[f.sort]).skip(p.skip).limit(p.limit),
      User.countDocuments(q),
    ])
    res.json(paged(items.map(u => u.toMasked()), total, p))
  }),
)
