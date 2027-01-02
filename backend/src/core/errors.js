// Throw these from anywhere; the error middleware turns them into JSON.
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export const badRequest = (message, details) => new ApiError(400, 'bad_request', message, details)
export const unauthorized = (message = 'Please sign in again.') => new ApiError(401, 'unauthorized', message)
export const forbidden = (message = 'You don’t have access to this.') => new ApiError(403, 'forbidden', message)
export const notFound = (what = 'Resource') => new ApiError(404, 'not_found', `${what} not found.`)
export const conflict = (message, code = 'conflict') => new ApiError(409, code, message)
export const insufficientCoins = (needed, balance) =>
  new ApiError(402, 'insufficient_coins', 'Not enough coins.', { needed, balance })

/**
 * express-rate-limit's default reply is plain text, which the app can't read:
 * it looks for { error: { code, message } } and otherwise shows a generic
 * "Something went wrong." This hands back the app's own shape, so the user is
 * told to wait instead. Pass it as a limiter's `handler`.
 */
export const rateLimited = (what = 'requests') => (req, res) => {
  const secs = Math.max(1, Math.ceil((req.rateLimit?.resetTime - Date.now()) / 1000) || 60)
  const mins = Math.ceil(secs / 60)
  res.status(429).json({
    error: {
      code: 'rate_limited',
      message: `Too many ${what}. Try again in ${mins === 1 ? 'a minute' : `${mins} minutes`}.`,
      details: { retryAfter: secs },
    },
  })
}
