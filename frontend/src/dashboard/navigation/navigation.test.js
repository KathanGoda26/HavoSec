import { describe, expect, it } from 'vitest'
import { dashboardNavigation, getDashboardNavigation, getNavigationSections, roleLabels } from './navigation'
import { USER_ROLES, getAuthenticatedHome } from '../../constants/auth'

const existingPaths = [
  '/dashboard/overview', '/dashboard/missions', '/dashboard/findings',
  '/dashboard/security-runs',
  '/dashboard/remediation',
  '/dashboard/activity', '/dashboard/settings',
]

describe('navigation extraction compatibility', () => {
  it.each([USER_ROLES.SECURITY_ANALYST, USER_ROLES.VIEWER])('groups %s workspace links without exposing platform entries', role => {
    const sections = getNavigationSections(role)
    expect(sections.map(section => section.label)).toEqual(['Workspace', 'Security', 'Operations', 'Management'])
    expect(sections.flatMap(section => section.items)).toEqual(getDashboardNavigation(role))
    expect(sections.find(section => section.id === 'security').items.map(item => item.name)).toEqual(['Mission Control', 'Findings', 'Security Runs', 'Remediation'])
  })
  it.each([USER_ROLES.SECURITY_ANALYST, USER_ROLES.VIEWER])('keeps platform health out of %s navigation', role => {
    expect(getDashboardNavigation(role).map(item => item.path)).toEqual(existingPaths)
    expect(roleLabels[role]).toBeTruthy()
  })

  it('sends only company administrators to admin', () => {
    expect(getAuthenticatedHome('superadmin')).toBe('/dashboard/overview')
    expect(getAuthenticatedHome(USER_ROLES.ADMIN)).toBe('/admin')
    expect(getAuthenticatedHome(USER_ROLES.VIEWER)).toBe('/dashboard/overview')
  })

  it('has unique paths and preserves existing icon components', () => {
    expect(new Set(dashboardNavigation.map(item => item.path)).size).toBe(dashboardNavigation.length)
    expect(dashboardNavigation.every(item => Boolean(item.icon))).toBe(true)
  })

  it('does not provide navigation for absent or unknown roles', () => {
    expect(getDashboardNavigation(undefined)).toEqual([])
    expect(getDashboardNavigation('unknown')).toEqual([])
  })

  it('supports legacy role aliases without maintaining a separate role state', () => {
    expect(getDashboardNavigation('super_admin')).toEqual(getDashboardNavigation('superadmin'))
  })
})
