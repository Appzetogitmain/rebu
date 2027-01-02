// Switches from the admin panel — App settings (the user app and everything
// app-wide) and Host app settings — as GET /config sends them.

/** A feature is on unless the admin turned it off (also while settings load). */
export const featureOn = (config, key) =>
  config?.settings?.features?.[key] !== false;

/** -1, 0 or 1 for "1.5.9" style versions. */
export function compareVersions(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** Why the whole app is stopped: 'maintenance', 'update' or null. */
export function appGate(config, version, os) {
  const s = config?.settings;
  if (!s) return null;
  if (s.maintenance) return 'maintenance';
  const below = v => !!v && compareVersions(version, v) < 0;
  if (below(s.minVersion?.[os])) return 'update';
  if (s.forceUpdate && below(s.latestVersion?.[os])) return 'update';
  return null;
}

/**
 * Help & support for one side of the app. The admin panel tags every complaint
 * topic and question with an audience — 'user' (App settings), 'host' (Host app
 * settings) or 'both' — and GET /config is public and cached for every app, so
 * the filtering happens here.
 *
 * `audience` is 'user' or 'host'. Rows saved before audiences existed have none
 * and are shown to everyone.
 */
export function supportFor(config, audience) {
  const s = config?.settings?.support || {};
  const mine = row => {
    const a = row?.audience || 'both';
    return a === 'both' || a === audience;
  };
  return {
    ...s,
    topics: (Array.isArray(s.topics) ? s.topics : []).filter(mine),
    faqs: (Array.isArray(s.faqs) ? s.faqs : []).filter(mine),
  };
}
