// Plain helpers and tables for the two App settings pages. Kept out of the
// component files so fast refresh keeps working.

export const VERSION = /^\d+\.\d+\.\d+$/
export const cmpVersion = (a, b) => {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

export const newId = p => `${p}${Date.now().toString(36)}`

/** Move item i of a list by `by` places, returning a new list. */
export const moved = (list, i, by) => {
  const out = [...list]
  const [x] = out.splice(i, 1)
  out.splice(i + by, 0, x)
  return out
}

// Must match SUPPORT_ICONS in the backend defaults: the app draws one icon per name.
export const SUPPORT_ICONS = [
  { value: 'card', label: 'Card / payment' },
  { value: 'wrench', label: 'Wrench / technical' },
  { value: 'shield', label: 'Shield / account' },
  { value: 'alert', label: 'Warning / report' },
  { value: 'help', label: 'Question mark' },
  { value: 'phone', label: 'Phone / call' },
  { value: 'video', label: 'Video call' },
  { value: 'chat', label: 'Chat bubble' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'user', label: 'Person' },
  { value: 'gift', label: 'Gift' },
  { value: 'live', label: 'Live' },
  { value: 'settings', label: 'Settings' },
  { value: 'clock', label: 'Clock' },
  { value: 'mail', label: 'Envelope' },
]

// ── Validators ───────────────────────────────────────────────────────────
export const waError = v => (v && !/^\+?\d[\d\s-]{8,16}$/.test(v.trim()) ? 'A phone number with country code, e.g. +91 98765 43210' : null)

/** Help & support, on either page. Contact fields are only on the user page. */
export const supportError = d => {
  const s = d.support || {}
  if (s.email !== undefined && s.email && !/^\S+@\S+\.\S+$/.test(s.email)) return 'Enter a valid support email, or leave it empty'
  if (s.whatsapp && !/^\+?[\d\s-]{8,20}$/.test(s.whatsapp)) return 'WhatsApp must be a phone number with country code'
  const topics = s.topics || []
  if (topics.some(t => !t.title.trim())) return 'Give every topic a title, or delete it'
  if (new Set(topics.map(t => t.title.trim().toLowerCase())).size !== topics.length) return 'Two topics have the same title'
  const faqs = s.faqs || []
  if (faqs.some(f => f.q.trim().length < 2 || f.a.trim().length < 2)) return 'Every question needs both a question and an answer'
  return null
}
