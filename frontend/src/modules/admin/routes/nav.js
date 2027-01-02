import {
  BadgeCheck,
  BarChart3,
  BellRing,
  Building2,
  CircleDollarSign,
  ClipboardCheck,
  Coins,
  CircleUserRound,
  Crown,
  FileText,
  Flag,
  Gift,
  Image,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  PhoneCall,
  Radio,
  ReceiptText,
  Scale,
  ScrollText,
  Settings,
  Target,
  Trophy,
  UserCog,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserPlus,
  UserRound,
  UsersRound,
  Wallet,
} from 'lucide-react'

export const SUPER_ADMIN = 'super_admin'

/**
 * Can this admin open this page? `me.pages` comes from the server: '*' for the
 * super admin, otherwise the pages their role opens. Pass several pages to
 * allow any of them.
 */
export const canAccess = (me, ...pages) => {
  const p = me?.pages
  return p === '*' || (Array.isArray(p) && pages.some(x => p.includes(x)))
}

/** Where this admin lands: the Dashboard if their role has it, else their first sidebar page. */
export const homeOf = me => {
  if (canAccess(me, 'dashboard')) return '/admin'
  for (const g of NAV) for (const i of g.items) if (canAccess(me, i.page)) return i.to
  return null
}

/** The admin's role name, as the server sent it. */
export const roleLabel = me => (me?.role === SUPER_ADMIN ? 'Super admin' : me?.roleName || 'Sub-admin')

/** Sidebar. `page` is the permission a role needs to see it (one per item, mirrored in backend/src/modules/admins/permissions.js); `badge(counts)` shows a live counter (see StoreProvider counts). */
export const NAV = [
  {
    title: 'Overview',
    items: [{ to: '/admin', label: 'Dashboard', icon: LayoutDashboard, page: 'dashboard', end: true }],
  },
  {
    title: 'People',
    items: [
      { to: '/admin/users', label: 'Users', icon: UserRound, page: 'users' },
      { to: '/admin/hosts', label: 'Hosts', icon: UsersRound, page: 'hosts' },
      { to: '/admin/host-performance', label: 'Host performance', icon: Trophy, page: 'host_performance' },
      { to: '/admin/host-targets', label: 'Host targets', icon: Target, page: 'host_targets' },
      {
        to: '/admin/host-applications',
        label: 'Host applications',
        icon: BadgeCheck,
        page: 'applications',
        badge: c => (c.pendingApplications || 0) + (c.pendingEdits || 0),
      },
      {
        to: '/admin/host-kyc',
        label: 'Host KYC',
        icon: ShieldCheck,
        page: 'kyc',
        badge: c => c.pendingKyc,
      },
      { to: '/admin/agencies', label: 'Agencies', icon: Building2, page: 'agencies' },
    ],
  },
  {
    title: 'Activity',
    items: [
      { to: '/admin/calls', label: 'Calls', icon: PhoneCall, page: 'calls' },
      {
        to: '/admin/lives',
        label: 'Lives & rooms',
        icon: Radio,
        page: 'lives',
        badge: c => c.liveNow,
      },
      { to: '/admin/moments', label: 'Moments', icon: Image, page: 'moments' },
    ],
  },
  {
    title: 'Safety & support',
    items: [
      {
        to: '/admin/reports',
        label: 'Reports',
        icon: Flag,
        page: 'reports',
        badge: c => c.openReports,
      },
      {
        to: '/admin/support',
        label: 'Support tickets',
        icon: LifeBuoy,
        page: 'support',
        badge: c => c.openTickets,
      },
    ],
  },
  {
    title: 'Finance',
    items: [
      { to: '/admin/finance/revenue', label: 'Revenue', icon: BarChart3, page: 'revenue' },
      { to: '/admin/finance/transactions', label: 'Transactions', icon: ReceiptText, page: 'transactions' },
      {
        to: '/admin/finance/withdrawals',
        label: 'Withdrawals',
        icon: Wallet,
        page: 'withdrawals',
        badge: c => c.withdrawalsRequested,
      },
      {
        to: '/admin/finance/disputes',
        label: 'Earning disputes',
        icon: Scale,
        page: 'disputes',
        badge: c => c.openDisputes,
      },
    ],
  },
  {
    title: 'Monetization',
    items: [
      { to: '/admin/monetization/economy', label: 'Economy & commission', icon: CircleDollarSign, page: 'economy' },
      { to: '/admin/monetization/coin-packs', label: 'Coin packs', icon: Coins, page: 'coin_packs' },
      { to: '/admin/monetization/gifts', label: 'Gifts', icon: Gift, page: 'gifts' },
      { to: '/admin/monetization/host-levels', label: 'Host levels & prices', icon: Sparkles, page: 'host_levels' },
      { to: '/admin/monetization/frames', label: 'Sender frames', icon: CircleUserRound, page: 'frames' },
      { to: '/admin/monetization/vip', label: 'VIP & Royal Club', icon: Crown, page: 'vip' },
      { to: '/admin/monetization/store', label: 'Store, tasks & families', icon: ShoppingBag, page: 'store' },
      { to: '/admin/monetization/referrals', label: 'Invite & refer', icon: UserPlus, page: 'economy' },
    ],
  },
  {
    title: 'Content',
    items: [
      { to: '/admin/content/banners', label: 'Banners & events', icon: Megaphone, page: 'banners' },
      { to: '/admin/content/notifications', label: 'Push notifications', icon: BellRing, page: 'notifications' },
      { to: '/admin/content/pages', label: 'Pages & policies', icon: FileText, page: 'pages' },
    ],
  },
  {
    title: 'System',
    items: [
      { to: '/admin/settings', label: 'App settings', icon: Settings, page: 'settings', end: true },
      { to: '/admin/settings/host', label: 'Host app settings', icon: UserCog, page: 'host_settings' },
      { to: '/admin/settings/admins', label: 'Sub-admins & roles', icon: ShieldCheck, page: 'admins' },
      { to: '/admin/settings/audit', label: 'Audit log', icon: ScrollText, page: 'audit' },
      { to: '/admin/data-checks', label: 'Data checks', icon: ClipboardCheck, page: 'data_checks' },
    ],
  },
]
