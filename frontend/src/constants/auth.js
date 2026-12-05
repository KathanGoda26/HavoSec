export const USER_ROLES = Object.freeze({ ADMIN: 'admin', SECURITY_ANALYST: 'security_analyst', VIEWER: 'viewer' })
export const ROLE_ALIASES = Object.freeze({ user: USER_ROLES.VIEWER, client: USER_ROLES.VIEWER })
export const normalizeRole = role => ROLE_ALIASES[role] || role || USER_ROLES.VIEWER
export const DASHBOARD_ROLES = Object.freeze([USER_ROLES.SECURITY_ANALYST, USER_ROLES.VIEWER])
export const ADMIN_ROLES = Object.freeze([USER_ROLES.ADMIN])
export const getAuthenticatedHome = role => normalizeRole(role) === USER_ROLES.ADMIN ? '/admin' : '/dashboard/overview'
