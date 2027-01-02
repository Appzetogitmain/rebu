import { featureOn } from './appSettings';

// The three genders an account or a host application can have. 'Other' is the
// value that has always been stored; "Not defined" is only its label, so
// nothing in the database has to change.
export const GENDER_OPTIONS = [
  { value: 'Female', label: 'Female' },
  { value: 'Male', label: 'Male' },
  { value: 'Other', label: 'Not defined' },
];
export const genderLabel = v =>
  GENDER_OPTIONS.find(g => g.value === v)?.label || v || '';

// Hosting is open to every gender unless an admin switches "Women only" back on
// (Admin → Host app settings → Who may host). Off by default.
export const womenOnly = config =>
  config?.settings?.hostApply?.womenOnly === true;

/** Whether this user may apply to host. */
export const canApplyToHost = (user, config) =>
  !womenOnly(config) || user?.gender === 'Female';

/** A short stable ID for a host, from their account id (shown in Host Center). */
export const hostIdLabel = user =>
  user?.id ? String(user.id).slice(-6).toUpperCase() : '—';

// Going live and opening rooms is for women only (admin: Live & rooms: women only).
export const liveWomenOnly = config =>
  config?.settings?.hostApply?.liveWomenOnly !== false;
const mayBroadcast = (user, config) =>
  !(liveWomenOnly(config) && user?.gender === 'Male');
export const canGoLive = (user, config) =>
  featureOn(config, 'goLive') && mayBroadcast(user, config);
export const canCreateRoom = (user, config) =>
  featureOn(config, 'rooms') && mayBroadcast(user, config);
