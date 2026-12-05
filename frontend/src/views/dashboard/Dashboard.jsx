import React, { Suspense, useEffect, useRef } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { CubeIcon, MoonIcon, SunIcon, UserCircleIcon } from '@heroicons/react/24/outline'
import DynamicSEO from '@/components/DynamicSEO'
import DashboardLoader from '@/components/ui/DashboardLoader'
import { useThemeStore } from '@/stores/themeStore'
import { useAuthStore } from '@/stores/authStore'
import { getDashboardNavigation } from '@/dashboard/navigation/navigation'
import WorkspaceRail from '@/dashboard/workspace/WorkspaceRail'
import '@/dashboard/workspace/workspace.css'

const railPaths = {
  Defense: ['findings', 'remediation', 'activity'],
  Offensive: ['missions', 'security-runs'],
}

function Dashboard() {
  const isDark = useThemeStore(state => state.isDark)
  const toggleTheme = useThemeStore(state => state.toggleTheme)
  const initializeTheme = useThemeStore(state => state.initializeTheme)
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const menu = useRef(null)
  const navigation = getDashboardNavigation(user?.role)
  const company = user?.company || 'HavoSec'
  useEffect(() => {
    initializeTheme()
  }, [initializeTheme])
  useEffect(() => {
    menu.current.open = false
    function dismiss(event) {
      if (!menu.current?.contains(event.target)) menu.current.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [pathname, search])
  const currentParams = new URLSearchParams(search)
  const overviewAsset = pathname === '/dashboard/overview' ? currentParams.get('asset') : null
  function railDestination(item) {
    const next = new URLSearchParams()
    if (item.path === '/dashboard/findings') {
      const assetId = currentParams.get('asset') || currentParams.get('asset_id')
      if (assetId) next.set('asset_id', assetId)
    }
    if (
      ['/dashboard/findings', '/dashboard/missions'].includes(item.path) &&
      currentParams.has('organization_id')
    ) {
      next.set('organization_id', currentParams.get('organization_id'))
    }
    return { pathname: item.path, search: next.toString() }
  }
  const themeLabel = isDark ? 'Switch to light mode' : 'Switch to dark mode'
  return (
    <div className="dashboard-layout hs-workspace">
      <DynamicSEO page="dashboard" />
      <header className="hs-header">
        <Link to="/dashboard/overview" className="hs-identity">
          <img src="/havosec-mark.svg" alt="" width="32" height="32" />
          <strong>{company}</strong>
        </Link>
        <button type="button" className="hs-theme-button" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
          {isDark ? <SunIcon aria-hidden="true" /> : <MoonIcon aria-hidden="true" />}
        </button>
        <details
          ref={menu}
          className="hs-account"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              menu.current.open = false
              menu.current.querySelector('summary').focus()
            }
          }}
        >
          <summary aria-label="Account and navigation">
            <UserCircleIcon />
          </summary>
          <div>
            {navigation
              .filter((item) => !Object.values(railPaths).flat().includes(item.path.split('/').pop()))
              .map((item) => (
                <Link key={item.path} to={item.path}>
                  {item.name}
                </Link>
              ))}
            <button
              type="button"
              onClick={() => {
                logout()
                navigate('/auth/login', { replace: true })
              }}
            >
              Sign out
            </button>
          </div>
        </details>
      </header>
      {Object.entries(railPaths).map(([title, paths]) => (
        <WorkspaceRail key={title} title={title}>
          {title === 'Defense' && overviewAsset && (
            <Link to={`/dashboard/assets/${encodeURIComponent(overviewAsset)}`} className="rail-item" title="Asset details">
              <span className="rail-icon"><CubeIcon aria-hidden="true" /></span>
              <span className="rail-word">Asset details</span>
            </Link>
          )}
          {paths
            .map((path) => navigation.find((item) => item.path === '/dashboard/' + path))
            .filter(Boolean)
            .map((item) => (
              <NavLink
                key={item.path}
                to={railDestination(item)}
                title={item.name}
                className={({ isActive }) => 'rail-item' + (isActive ? ' active' : '')}
              >
                <span className="rail-icon">
                  <item.icon aria-hidden="true" />
                </span>
                <span className="rail-word">{item.name}</span>
              </NavLink>
            ))}
        </WorkspaceRail>
      ))}
      <div className="hs-canvas">
        <Suspense fallback={<DashboardLoader label="Loading page…" />}>
          <Outlet />
        </Suspense>
      </div>
    </div>
  )
}

export default Dashboard
