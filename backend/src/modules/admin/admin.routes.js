import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin } from '../../core/auth.js'
import { ah, parse } from '../../core/http.js'
import { badRequest } from '../../core/errors.js'
import { audit } from '../audit/audit.model.js'
import { Admin } from '../admins/admin.model.js'
import { adminPushRoutes } from './adminPush.js'
import { badgesAdmin, dashboardAdmin } from './dashboard.routes.js'
import { usersAdmin } from './users.routes.js'
import { hostsAdmin } from './hosts.routes.js'
import { applicationsAdmin } from './applications.routes.js'
import { kycAdmin } from './kyc.routes.js'
import { invitesAdmin } from '../hosts/invites.js'
import { hostControlAdmin, hostEditsAdmin } from './hostControl.routes.js'
import { dataChecksAdmin } from './dataChecks.routes.js'
import { agenciesAdmin } from './agencies.routes.js'
import { callsAdmin, livesAdmin } from './activity.routes.js'
import { reportsAdmin, supportAdmin } from './safety.routes.js'
import { financeAdmin } from './finance.routes.js'
import { configAdmin } from './config.routes.js'
import { contentAdmin } from './content.routes.js'
import { adminsAdmin, auditAdmin, rolesAdmin } from './admins.routes.js'
import { momentsAdmin } from '../moments/moments.js'
import { targetsAdmin } from '../hosts/targets.js'
import { imageUpload, lottieUpload } from '../uploads/uploads.routes.js'

export { publicContentRoutes } from './content.routes.js'

// Mounted at /api/admin. Each sub-router checks its own panel section.
export const adminRoutes = Router()

adminRoutes.get('/me', requireAdmin(Admin), (req, res) => res.json({ admin: req.admin }))

// Any admin can change their own password (and must, after a reset).
adminRoutes.post(
  '/me/password',
  requireAdmin(Admin),
  ah(async (req, res) => {
    const { current, next } = parse(z.object({ current: z.string().min(1), next: z.string().min(8, 'Use at least 8 characters.').max(100) }).strict(), req.body)
    if (!(await req.admin.checkPassword(current))) throw badRequest('Your current password is wrong.')
    if (current === next) throw badRequest('Choose a password you haven’t used here.')
    req.admin.passwordHash = await Admin.hash(next)
    req.admin.mustChangePassword = false
    await req.admin.save()
    await audit(req, 'Changed their own password', req.admin._id)
    res.json({ admin: req.admin })
  }),
)

adminRoutes.use('/me/push', adminPushRoutes)
adminRoutes.use('/dashboard', dashboardAdmin)
adminRoutes.use('/badges', badgesAdmin)
adminRoutes.use('/users', usersAdmin)
adminRoutes.use('/hosts', hostControlAdmin) // controls, warnings, performance (before /:id routes)
adminRoutes.use('/hosts', hostsAdmin)
adminRoutes.use('/host-edits', hostEditsAdmin)
adminRoutes.use('/applications', applicationsAdmin)
adminRoutes.use('/kyc', kycAdmin)
adminRoutes.use('/host-invites', invitesAdmin)
adminRoutes.use('/agencies', agenciesAdmin)
adminRoutes.use('/calls', callsAdmin)
adminRoutes.use('/lives', livesAdmin)
adminRoutes.use('/moments', momentsAdmin)
adminRoutes.use('/targets', targetsAdmin)
adminRoutes.use('/reports', reportsAdmin)
adminRoutes.use('/support', supportAdmin)
adminRoutes.use('/finance', financeAdmin)
adminRoutes.use('/config', configAdmin)
adminRoutes.use('/content', contentAdmin)
// Banner images etc.: raw image body → { url }
// Banners and host photos (WhatsApp registration).
adminRoutes.post('/uploads', requireAdmin(Admin, 'banners', 'hosts'), ...imageUpload(() => 'admin'))
adminRoutes.post('/uploads/animation', requireAdmin(Admin, 'gifts'), lottieUpload)
adminRoutes.use('/admins/roles', rolesAdmin)
adminRoutes.use('/admins', adminsAdmin)
adminRoutes.use('/audit', auditAdmin)
adminRoutes.use('/data-checks', dataChecksAdmin)
