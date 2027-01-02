// Profile edit approval: an approved host's changes to her public name, photos
// and bio wait for an admin (Host app settings → Host applications → "Approve profile edits").
// Until then users keep seeing the approved profile.
import { getConfig } from '../config/config.service.js'
import { HostProfileEdit } from './hosts.models.js'
import { toAdmins } from '../../core/realtime.js'

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * Called when a host saves her profile. `next` may hold name / photos / bio.
 * With approval on: stores (or replaces) one pending request and leaves the public profile alone.
 * With approval off: applies the change to the public profile straight away.
 * Returns 'pending' | 'applied' | null (nothing public changed).
 */
export async function submitProfileEdit(user, next) {
  const h = user.host
  if (!h?.approved) return null
  const cur = { name: h.displayName || user.name, photos: h.photos?.length ? [...h.photos] : [...(user.photos || [])], bio: h.bio || '' }
  const want = {
    name: next.name !== undefined ? next.name : cur.name,
    photos: next.photos !== undefined ? next.photos : cur.photos,
    bio: next.bio !== undefined ? next.bio : cur.bio,
  }
  if (same(want, cur)) return null
  if (getConfig().settings.hostApply?.editApproval === false) {
    h.displayName = want.name
    h.photos = want.photos
    h.bio = want.bio
    h.edit = { status: null }
    return 'applied'
  }
  await HostProfileEdit.updateMany({ host: user._id, status: 'pending' }, { status: 'rejected', reason: 'Replaced by a newer change', reviewedBy: 'REBU', reviewedAt: new Date() })
  await HostProfileEdit.create({ host: user._id, ...want, before: cur })
  toAdmins('profileEdit:new', { host: String(user._id), name: want.name })
  h.edit = { status: 'pending', at: new Date() }
  return 'pending'
}
