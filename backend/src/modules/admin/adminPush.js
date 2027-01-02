// Browser notifications for the admin panel: what needs an admin's attention
// (toAdmins events) also reaches admins who turned them on, with the panel closed.
import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin } from '../../core/auth.js'
import { ah, parse } from '../../core/http.js'
import { sendPush } from '../../core/push.js'
import { onAdminEvent } from '../../core/realtime.js'
import { Admin } from '../admins/admin.model.js'

const MAX_BROWSERS = 5

// Event → who may see it (panel page), the text, and the page a click opens.
// No names or amounts: these show on locked and shared screens.
const ALERTS = {
  'report:new': p => ({ page: 'reports', title: p.priority === 'high' ? 'New urgent report' : 'New report', body: 'A user reported something. Tap to review.', url: '/admin/reports' }),
  'support:new': () => ({ page: 'support', title: 'New support ticket', body: 'Someone needs help.', url: '/admin/support' }),
  'support:message': () => ({ page: 'support', title: 'New reply on a ticket', body: 'A user replied to support.', url: '/admin/support' }),
  'application:new': () => ({ page: 'applications', title: 'New host application', body: 'Someone applied to become a host.', url: '/admin/host-applications' }),
  'profileEdit:new': () => ({ page: 'applications', title: 'Host profile change', body: 'A host’s changes are waiting for approval.', url: '/admin/host-applications' }),
  'kyc:new': () => ({ page: 'kyc', title: 'New KYC to check', body: 'A host sent her Aadhaar and bank details.', url: '/admin/host-kyc' }),
  'withdrawal:new': () => ({ page: 'withdrawals', title: 'New withdrawal request', body: 'A host asked for a payout.', url: '/admin/finance/withdrawals' }),
  'withdrawal:receipt': p => (p.status === 'not_received' ? { page: 'withdrawals', title: 'Payment not received', body: 'A host says a payout didn’t arrive.', url: '/admin/finance/withdrawals?tab=not_received' } : null),
  'dispute:new': () => ({ page: 'disputes', title: 'New earning dispute', body: 'A host reported an earning.', url: '/admin/finance/disputes' }),
}

async function alertAdmins(event, payload) {
  const make = ALERTS[event]
  if (!make) return
  const alert = make(payload || {})
  if (!alert) return
  const { page, title, body, url } = alert
  await Admin.freshRoles?.()
  const admins = await Admin.find({ status: 'active', 'webPush.0': { $exists: true } })
  await Promise.all(
    admins
      .filter(a => a.can(page))
      .flatMap(a =>
        a.webPush.map(async token => {
          // Data only: the panel's service worker shows it (frontend/public/admin-push-sw.js).
          const r = await sendPush(token, { title, body, dataOnly: true, data: { url, tag: event } })
          if (r === 'invalid_token') await Admin.updateOne({ _id: a._id }, { $pull: { webPush: token } })
        }),
      ),
  )
}
onAdminEvent((event, payload) => alertAdmins(event, payload).catch(e => console.error('[admin push]', e.message)))

// Mounted at /api/admin/me/push. Any admin, for their own browser.
export const adminPushRoutes = Router()
const tokenIn = body => parse(z.object({ token: z.string().min(20).max(400) }).strict(), body).token

adminPushRoutes.put(
  '/',
  requireAdmin(Admin),
  ah(async (req, res) => {
    const token = tokenIn(req.body)
    // A browser belongs to whoever signed in there last.
    await Admin.updateMany({ webPush: token }, { $pull: { webPush: token } })
    await Admin.updateOne({ _id: req.admin._id }, { $push: { webPush: { $each: [token], $slice: -MAX_BROWSERS } } })
    res.json({ ok: true })
  }),
)

adminPushRoutes.delete(
  '/',
  requireAdmin(Admin),
  ah(async (req, res) => {
    await Admin.updateOne({ _id: req.admin._id }, { $pull: { webPush: tokenIn(req.body) } })
    res.json({ ok: true })
  }),
)
