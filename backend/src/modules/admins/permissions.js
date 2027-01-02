// Admin panel pages a role can be given. One entry per sidebar item.
// Keep in step with frontend/src/modules/admin/routes/nav.js (`page` on each item).
export const PAGES = {
  dashboard: 'Dashboard',
  users: 'Users',
  hosts: 'Hosts',
  host_targets: 'Host targets',
  host_performance: 'Host performance & ranking',
  applications: 'Host applications',
  kyc: 'Host KYC',
  agencies: 'Agencies',
  calls: 'Calls',
  lives: 'Lives & rooms',
  moments: 'Moments',
  reports: 'Reports',
  support: 'Support tickets',
  revenue: 'Revenue',
  transactions: 'Transactions',
  withdrawals: 'Withdrawals',
  disputes: 'Earning disputes',
  economy: 'Economy & commission',
  coin_packs: 'Coin packs',
  gifts: 'Gifts',
  host_levels: 'Host levels & prices',
  frames: 'Sender frames',
  vip: 'VIP & Royal Club',
  store: 'Store, tasks & families',
  banners: 'Banners & events',
  notifications: 'Push notifications',
  pages: 'Pages & policies',
  settings: 'App settings (user & platform)',
  host_settings: 'Host app settings',
  data_checks: 'Data checks & approvals',
  admins: 'Sub-admins & roles',
  audit: 'Audit log',
}
export const PAGE_KEYS = Object.keys(PAGES)
// Managing sub-admins and roles stays with super admins: a role that could edit
// roles could make itself a super admin.
export const ASSIGNABLE_PAGES = PAGE_KEYS.filter(p => p !== 'admins')

/** The built-in role with every page. It can't be edited or deleted. */
export const SUPER_ADMIN = 'super_admin'

// Created once on servers that had the old fixed roles, so existing admins keep
// the same access. After that they are ordinary roles: edit or delete them.
export const STARTER_ROLES = [
  {
    key: 'moderator',
    name: 'Moderator',
    description: 'Looks after people and content: users, hosts, applications, activity, reports and support.',
    pages: ['dashboard', 'users', 'hosts', 'host_targets', 'host_performance', 'applications', 'kyc', 'agencies', 'calls', 'lives', 'moments', 'reports', 'support', 'banners', 'notifications', 'pages', 'host_settings'],
  },
  {
    key: 'finance',
    name: 'Finance',
    description: 'Handles money: revenue, payments, withdrawals, disputes and prices.',
    pages: ['dashboard', 'users', 'hosts', 'host_targets', 'host_performance', 'agencies', 'kyc', 'revenue', 'transactions', 'withdrawals', 'disputes', 'economy', 'coin_packs', 'gifts', 'host_levels', 'frames', 'vip', 'store'],
  },
  {
    key: 'support',
    name: 'Support',
    description: 'Helps users: support tickets, reports, calls and user and host profiles.',
    pages: ['dashboard', 'users', 'hosts', 'host_targets', 'calls', 'reports', 'support'],
  },
]

// Which page each app setting belongs to (PUT /api/admin/config/:key).
export const CONFIG_PAGE = {
  economy: 'economy',
  withdrawal: 'withdrawals',
  diamondsPerCoin: 'economy',
  coinPacks: 'coin_packs',
  gifts: 'gifts',
  hostCategories: 'host_levels',
  hostLevels: 'host_levels',
  rateTiers: 'host_levels',
  senderTiers: 'frames',
  vipTiers: 'vip',
  royalClub: 'vip',
  storeItems: 'store',
  tasks: 'store',
  families: 'store',
  referral: 'economy',
  // A full `settings` save still needs the user & platform page. The two
  // settings pages write through PUT /config/settings/:scope instead, which
  // checks SCOPE_PAGE in modules/config/settingsScope.js.
  settings: 'settings',
}
