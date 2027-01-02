// Users as a host sees them: a code, never a name. The shape has no `name` key
// at all, so no screen can print one by accident.
export function toAppUser(p) {
  return {
    id: p.id,
    code: p.code,
    photo: p.photo || null,
    age: p.age,
    gender: p.gender,
    city: p.city || '',
    online: !!p.online,
    verified: !!p.verified,
    vip: p.vip || 0,
    joinedAt: p.joinedAt || null,
  };
}

const MIN = 60000;

/** "Joined today" / "3d ago" — how new an account is, at a glance. */
export function joinedLabel(at) {
  if (!at) return '';
  const days = Math.floor(
    (Date.now() - new Date(at).getTime()) / (24 * 60 * MIN),
  );
  if (days <= 0) return 'Joined today';
  if (days === 1) return 'Joined yesterday';
  if (days < 30) return `Joined ${days}d ago`;
  const months = Math.floor(days / 30);
  return months < 12
    ? `Joined ${months}mo ago`
    : `Joined ${Math.floor(months / 12)}y ago`;
}
