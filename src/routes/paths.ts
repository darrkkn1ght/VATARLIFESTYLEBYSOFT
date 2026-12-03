export const ROUTES = {
  // Public
  home: '/',
  about: '/about',
  membership: '/membership',
  competitions: '/competitions',
  leaderboard: '/leaderboard',
  marketplace: '/marketplace',
  exchange: '/exchange',
  howItWorks: '/how-it-works',
  contact: '/contact',

  // Authentication & Approval Status
  login: '/login',
  register: '/register',
  updatePassword: '/update-password',
  membershipStatus: '/membership-status',

  // Member
  dashboard: '/dashboard',
  dashboardProfile: '/dashboard/profile',
  dashboardMembership: '/dashboard/membership',
  dashboardAnnouncements: '/dashboard/announcements',
  dashboardActivity: '/dashboard/activity',
  dashboardCompetitions: '/dashboard/competitions',
  dashboardCompetitionDetail: '/dashboard/competitions/:id',
  dashboardLeaderboard: '/dashboard/leaderboard',
  dashboardAchievements: '/dashboard/achievements',
  dashboardMarketplace: '/dashboard/marketplace',
  dashboardVendors: '/dashboard/vendors',
  dashboardVendorStore: '/dashboard/vendors/:slug',
  dashboardMarketplaceOrders: '/dashboard/marketplace/orders',
  dashboardTreasury: '/dashboard/treasury',

  // Administration
  admin: '/admin',
  adminMembers: '/admin/members',
  adminCompetitions: '/admin/competitions',
  adminLeaderboard: '/admin/leaderboard',
  adminMarketplace: '/admin/marketplace',
  adminReviews: '/admin/reviews',
  adminAnnouncements: '/admin/announcements',
} as const;
