import React, { useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuthStore } from '@/stores/authStore'
import { USER_ROLES } from '@/constants/auth'
import { getApiError } from '@/services/apiClient'
import { gsap } from 'gsap'
import { loadOptions } from '@/services/loadOptions'
import {
  ArrowRightIcon,
  ChartBarIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  ShieldCheckIcon,
} from '@heroicons/react/24/outline'
import ResourceState from '@/components/ui/ResourceState'
import usePollingResource from '@/hooks/usePollingResource'
import { FINDING_STATUS_LABELS } from '@/dashboard/findings/status'
import { RUN_STATUS_LABELS } from '@/dashboard/security-runs/status'
import { ACTIVITY_TYPES } from '@/dashboard/activity/activity'
import { SEVERITY_COLORS } from '@/dashboard/overview/overview'
import AssetCarousel from '@/dashboard/overview/AssetCarousel'
import { SurfaceReview } from '@/dashboard/assets/SurfaceReview'
import { securityApi, displayDate } from '@/services/securityApi'
import './overview.css'

const severityLevels = ['critical', 'high', 'medium', 'low', 'info']

function OverviewPanel({ id, title, to, action, children }) {
  return (
    <section className="hs-overview-panel" aria-labelledby={id}>
      <header className="hs-overview-panel-header">
        <h2 id={id}>{title}</h2>
        {to && <Link to={to}>{action} <ArrowRightIcon aria-hidden="true" /></Link>}
      </header>
      {children}
    </section>
  )
}

function Summary({ data }) {
  const latest = data.latest_security_run
  const metrics = [
    { label: 'Open findings', value: data.open_findings, icon: ChartBarIcon },
    { label: 'Critical findings', value: data.critical_findings, icon: ExclamationTriangleIcon },
    { label: 'Remediation records', value: data.counts.remediations, icon: ShieldCheckIcon },
    {
      label: 'Latest security run',
      value: latest ? (RUN_STATUS_LABELS[latest.status] || latest.status) : 'No runs yet',
      date: latest?.started_at || latest?.created_at,
      icon: ClockIcon,
    },
  ]

  return (
    <dl className="hs-overview-summary" aria-label="Security summary">
      {metrics.map(({ label, value, date, icon: Icon }) => (
        <div key={label}>
          <dt><Icon aria-hidden="true" /> {label}</dt>
          <dd>{value}{date && <time dateTime={date}>{displayDate(date)}</time>}</dd>
        </div>
      ))}
    </dl>
  )
}

function SeverityBreakdown({ counts, total }) {
  if (total === 0) return <p className="hs-overview-empty">No open findings to break down by severity.</p>

  return (
    <ul className="hs-severity-list">
      {severityLevels.map(level => {
        const count = counts[level] ?? 0
        return (
          <li key={level}>
            <span>{level}</span>
            <div className="hs-severity-track" aria-hidden="true">
              <div style={{ width: `${Math.min(100, (count / total) * 100)}%`, background: SEVERITY_COLORS[level] || '#64748b' }} />
            </div>
            <strong>{count}</strong>
          </li>
        )
      })}
    </ul>
  )
}

function AssetOverview({ asset }) {
  const findings = usePollingResource(
    () => loadOptions(securityApi.listFindings, { asset_id: asset.id }), [asset.id],
  )
  const open = (findings.data ?? []).filter(finding => finding.status !== 'resolved')
  const counts = Object.fromEntries(severityLevels.map(level => [
    level, open.filter(finding => finding.severity === level).length,
  ]))
  return <div className="hs-overview-grid">
    <OverviewPanel id="asset-overview" title={asset.name}
      to={`/dashboard/assets/${asset.id}`} action="Asset details">
      <p className="hs-overview-empty">{asset.target}</p>
      <ResourceState {...findings} onRetry={findings.reload} noun="asset findings" />
      {findings.data && !findings.loading && !findings.error && <p>{open.length} open findings</p>}
    </OverviewPanel>
    {findings.data && !findings.loading && !findings.error &&
      <OverviewPanel id="asset-severity" title="Open findings by severity"
        to={`/dashboard/findings?asset_id=${encodeURIComponent(asset.id)}`} action="View findings">
        <SeverityBreakdown counts={counts} total={open.length} />
      </OverviewPanel>}
  </div>
}

const integrationsPath = '/dashboard/settings?section=integrations'

function RepositoryOverview({ repository }) {
  const id = repository.repository_id
  const navigate = useNavigate()
  const role = useAuthStore(state => state.user?.role)
  const canStart = [USER_ROLES.ADMIN, USER_ROLES.SECURITY_ANALYST].includes(role)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const scan = usePollingResource(() => securityApi.getRepositoryBaseline(id), [id], {
    shouldPoll: mission => ['queued', 'running', 'awaiting_approval'].includes(mission?.status),
  })
  async function start() {
    setBusy(true)
    setError('')
    try {
      const mission = await securityApi.startRepositoryBaseline(id, scan.data?.id)
      navigate(`/dashboard/missions/${mission.id}`)
    } catch (err) {
      setError(getApiError(err, 'The first scan could not be queued. Try again.'))
    } finally { setBusy(false) }
  }
  return (
    <OverviewPanel id="repository-overview" title={repository.full_name}
      to={integrationsPath} action="Manage GitHub access">
      <p className="hs-overview-empty">Authorized · Default branch {repository.default_branch}</p>
      <ResourceState {...scan} onRetry={scan.reload} noun="first scan" />
      {!scan.loading && !scan.error && (scan.data ? <div>
        <p>Latest repository scan · {scan.data.status.replaceAll('_', ' ')} · <code>{scan.data.source_commit?.slice(0, 8)}</code></p>
        <Link to={`/dashboard/missions/${scan.data.id}`}>View scan details and report →</Link>
        {canStart && !['queued', 'running', 'awaiting_approval'].includes(scan.data.status) &&
          <p><button type="button" onClick={start} disabled={busy} className="btn-secondary">
            {busy ? 'Queueing…' : 'Scan again'}
          </button></p>}
      </div> : <>
        <p>The first scan checks a read-only copy of the default branch.</p>
        {canStart && <button type="button" className="btn-primary" onClick={start} disabled={busy}>
          {busy ? 'Queueing scan…' : 'Start first scan'}
        </button>}
      </>)}
      {error && <p className="form-error" role="alert">{error}</p>}
    </OverviewPanel>
  )
}

function Overview() {
  const assets = usePollingResource(() => loadOptions(securityApi.listAssets, { status: 'active' }), [])
  const github = usePollingResource(async () => {
    const integration = await securityApi.getGitHubIntegration()
    if (integration?.status !== 'active') return []
    const { items } = await securityApi.listGitHubRepositories()
    return items.filter(repository => repository.authorized && repository.connection_status === 'active'
      && repository.integration_id === integration.id)
  }, [])
  const [params, setParams] = useSearchParams()
  const content = useRef(null)
  const activeAssets = assets.error ? [] : assets.data ?? []
  const linkedRepoIds = new Set(activeAssets.flatMap(asset => asset.source_control
    ? [String(asset.source_control.repository_id)] : []))
  const repositories = github.error ? [] : github.data ?? []
  const slides = [
    { key: 'all', name: 'All assets', description: 'Company-wide security activity' },
    ...activeAssets.map(asset => ({
      key: `asset:${asset.id}`, name: asset.name,
      description: asset.source_control?.repository_full_name || asset.target, asset,
    })),
    ...repositories.filter(repository => !linkedRepoIds.has(String(repository.repository_id))).map(repository => ({
      key: `github:${repository.repository_id}`, name: repository.full_name,
      description: 'GitHub repository · Authorized', repository,
    })),
  ]
  const activeIndex = Math.max(0, slides.findIndex(slide => slide.asset
    ? slide.asset.id === params.get('asset') || (slide.asset.source_control &&
      String(slide.asset.source_control.repository_id) === params.get('repository'))
    : slide.repository && String(slide.repository.repository_id) === params.get('repository')))
  const selection = slides[activeIndex]
  const loading = assets.loading || github.loading

  useLayoutEffect(() => {
    if (!content.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const context = gsap.context(() => {
      gsap.fromTo(content.current, { opacity: .45, y: 8 }, { opacity: 1, y: 0, duration: .28, ease: 'power2.out' })
    })
    return () => context.revert()
  }, [selection.key])

  function selectSlide(index) {
    const slide = slides[index]
    if (!slide || index === activeIndex) return
    const next = new URLSearchParams(params)
    next.delete('asset')
    next.delete('repository')
    if (slide.asset) next.set('asset', slide.asset.id)
    if (slide.repository) next.set('repository', String(slide.repository.repository_id))
    setParams(next, { replace: true })
  }

  return <div className="hs-overview">
    <header className="hs-overview-header"><h1 data-testid="overview-title">Overview</h1></header>
    <ResourceState loading={loading} noun="asset slides" />
    {!loading && <>
      <ResourceState error={assets.error} onRetry={assets.reload} noun="assets" />
      <ResourceState error={github.error} onRetry={github.reload} noun="GitHub repositories" />
      <AssetCarousel slides={slides} activeIndex={activeIndex} onSelect={selectSlide} />
      {slides.length === 1 && !assets.error && !github.error && (
        <p className="hs-slide-position">No active assets or authorized GitHub repositories yet.{' '}
          <Link to={integrationsPath}>Open App integrations</Link>
        </p>
      )}
    </>}
    <div ref={content} className="hs-overview">
      {selection.asset && <AssetOverview key={selection.asset.id} asset={selection.asset} />}
      {['domain', 'application'].includes(selection.asset?.type) &&
        <SurfaceReview key={selection.asset.id} asset={selection.asset} />}
      {(selection.repository || selection.asset?.source_control) && repositories.filter(repo =>
        repo.repository_id === (selection.repository?.repository_id ?? selection.asset?.source_control?.repository_id)
      ).map(repo => <RepositoryOverview key={repo.repository_id} repository={repo} />)}
      {!selection.asset && !selection.repository && <CompanyOverview />}
    </div>
  </div>
}

function CompanyOverview() {
  const { data, loading, error, reload } = usePollingResource(() => securityApi.getOverview({}), [])

  return (
    <div className="hs-overview">
      <ResourceState loading={loading} error={error} onRetry={reload} noun="Overview" />
      {data && !loading && !error && <>
        <Summary data={data} />
        <div className="hs-overview-grid">
          <OverviewPanel id="recent-findings" title="Recent findings" to="/dashboard/findings" action="View findings">
            {data.recent_findings.length ? <ul className="hs-overview-list">
              {data.recent_findings.map(finding => (
                <li key={finding.id}>
                  <div>
                    <strong>{finding.title}</strong>
                    <small>{finding.location || 'Location unavailable'} · {displayDate(finding.last_detected_at)}</small>
                  </div>
                  <span className={`severity-badge ${finding.severity}`}>{finding.severity}</span>
                  <span className="hs-overview-status">{FINDING_STATUS_LABELS[finding.status] || finding.status}</span>
                </li>
              ))}
            </ul> : <p className="hs-overview-empty">No findings have been recorded.</p>}
          </OverviewPanel>

          <OverviewPanel id="open-by-severity" title="Open findings by severity">
            <SeverityBreakdown counts={data.severity_counts} total={data.open_findings} />
          </OverviewPanel>

          <OverviewPanel id="recent-runs" title="Recent security runs" to="/dashboard/security-runs" action="View runs">
            {data.recent_runs.length ? <ul className="hs-overview-list">
              {data.recent_runs.map(run => (
                <li key={run.id}>
                  <div>
                    <Link to={`/dashboard/security-runs/${run.id}`}>{run.type}</Link>
                    <small>{displayDate(run.started_at || run.created_at)}</small>
                  </div>
                  <span className="hs-overview-status">{RUN_STATUS_LABELS[run.status] || run.status}</span>
                </li>
              ))}
            </ul> : <p className="hs-overview-empty">No security runs have been recorded.</p>}
          </OverviewPanel>

          <OverviewPanel id="recent-activity" title="Recent activity" to="/dashboard/activity" action="View activity">
            {data.recent_activity.length ? <ul className="hs-overview-list">
              {data.recent_activity.map(event => (
                <li key={event.id}>
                  <div>
                    <strong>{event.message}</strong>
                    <small>{ACTIVITY_TYPES[event.event_type] || event.event_type} · {displayDate(event.created_at)}</small>
                  </div>
                </li>
              ))}
            </ul> : <p className="hs-overview-empty">No recent activity to show.</p>}
          </OverviewPanel>
        </div>
        <Link className="hs-overview-remediation" to="/dashboard/remediation">
          <ShieldCheckIcon aria-hidden="true" /> Review remediation <ArrowRightIcon aria-hidden="true" />
        </Link>
      </>}
    </div>
  )
}

export default Overview
