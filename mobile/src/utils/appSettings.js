// Switches from Admin → App settings, as GET /config sends them.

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
