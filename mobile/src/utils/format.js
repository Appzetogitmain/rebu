// Indian digit grouping (1,23,456) without relying on the device's Intl support.
export function num(value) {
  const n = Math.round(Number(value) || 0);
  const sign = n < 0 ? '-' : '';
  const s = String(Math.abs(n));
  if (s.length <= 3) return sign + s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${sign}${rest},${last3}`;
}

/**
 * Hides the middle of a verified number while keeping the country code and
 * the last four digits: "918909090909" → "+91 ••••••0909".
 * The input may arrive with or without a country code, spaces or a "+".
 */
export function maskPhone(value, fallbackCode = '91') {
  const raw = String(value || '').replace(/\D/g, '');
  if (!raw) return '';
  // Indian numbers are 10 digits; anything longer carries its country code.
  const code = raw.length > 10 ? raw.slice(0, raw.length - 10) : fallbackCode;
  const local = raw.length > 10 ? raw.slice(-10) : raw;
  const last4 = local.slice(-4);
  const hidden = '•'.repeat(Math.max(local.length - 4, 0));
  return `+${code} ${hidden}${last4}`;
}
