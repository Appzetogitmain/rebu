import { ApiError } from './errors.js'
import { getConfig } from '../modules/config/config.service.js'

// Still allowed while the app is closed: reading your own account, and finishing
// something already under way (a call, a live, a payment that has been made).
const FINISH = [/^\/calls\/[^/]+\/(end|cancel|decline)$/, /^\/lives\/[^/]+\/(end|leave)$/, /^\/wallet\/orders\/[^/]+\/confirm$/]

const allowed = req =>
  /^\/(admin|auth\/admin)(\/|$)/.test(req.path) ||
  (req.method === 'GET' && /^\/me\/?$/.test(req.path)) ||
  (req.method === 'POST' && FINISH.some(r => r.test(req.path)))

/** Admin → App settings → Platform → Maintenance mode: everything else in the API answers 503. */
export function maintenanceGate(req, res, next) {
  const { maintenance, maintenanceMessage } = getConfig().settings
  if (!maintenance || allowed(req)) return next()
  next(new ApiError(503, 'maintenance', maintenanceMessage || 'REBU is getting an upgrade. We’ll be back shortly.'))
}
