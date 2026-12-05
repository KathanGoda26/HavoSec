import { loadOptions } from '@/services/loadOptions'
import React, { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useLocation, useParams } from 'react-router-dom'
import Card from '@/components/ui/Card'
import ResourceState from '@/components/ui/ResourceState'
import { USER_ROLES } from '@/constants/auth'
import usePollingResource from '@/hooks/usePollingResource'
import { getApiError } from '@/services/apiClient'
import { displayDate, securityApi } from '@/services/securityApi'
import { useAuthStore } from '@/stores/authStore'

const missionPath = '/dashboard/missions'
const organizationQuery = organizationId => organizationId ? `?organization_id=${encodeURIComponent(organizationId)}` : ''
const organizationParams = organizationId => organizationId ? { organization_id: organizationId } : undefined
const pageSize = 25
const maxOffset = 100000
const activeStatuses = new Set(['queued', 'running', 'awaiting_approval'])
const taskLabels = {
  prepare: 'Prepare scope',
  assess: 'Assess fixture',
  summarize: 'Summarize results',
}
const statusLabels = {
  queued: 'Queued',
  running: 'Running',
  awaiting_approval: 'Awaiting approval',
  completed: 'Completed',
  partial: 'Partial',
  failed: 'Failed',
  cancelled: 'Cancelled',
  needs_review: 'Needs review',
}
const actionLabels = { allow: 'Allowed', deny: 'Denied', require_approval: 'Awaiting approval' }
const fixtureScan = 'fixture_repository_assessment'
const fixtureRemediation = 'fixture_remediation_verification'
const githubScan = 'github_repository_assessment'
const missionTitles = {
  repository_assessment: 'Simulated assessment',
  [fixtureScan]: 'Semgrep fixture assessment',
  [fixtureRemediation]: 'Fixture patch verification',
  [githubScan]: 'GitHub repository assessment',
}
const scanGaps = {
  invalid_fixture_commit: 'The fixture commit is invalid.',
  fixture_files_missing_from_scan: 'Some fixture files were outside the scan coverage.',
  files_missing_from_scan: 'Some eligible files were outside the scan coverage.',
  scanner_reported_errors: 'Semgrep reported errors.',
  fixture_scan_failed: 'The scan could not be completed.',
  repository_scan_failed: 'The repository scan could not be completed.',
  github_source_unavailable: 'The pinned source could not be retrieved from GitHub.',
  invalid_source_commit: 'The repository commit is invalid.',
  source_limit_exceeded: 'Some source files exceeded the pilot scan limits.',
  unsafe_source_entry: 'Some source entries could not be materialized safely.',
  no_supported_source_files: 'There were no supported source files to scan.',
}

function MissionStatus({ status }) {
  return <span className={`status-badge ${status}`}>{statusLabels[status] || status}</span>
}

function CreateMission({ organizationId }) {
  const navigate = useNavigate()
  const initial = useLocation().state?.repositorySetup
  const [projectId, setProjectId] = useState(initial?.projectId || '')
  const [assetId, setAssetId] = useState(initial?.assetId || '')
  const [objective, setObjective] = useState(initial ? 'Assess the linked GitHub repository' : '')
  const [missionType, setMissionType] = useState(initial ? 'github_repository_assessment' : 'repository_assessment')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const inFlight = useRef(false)
  const mounted = useRef(false)
  const requestKeys = useRef(new Map())
  const scope = organizationParams(organizationId)
  const projects = usePollingResource(() => loadOptions(securityApi.listProjects, { ...scope, status: 'active' }), [organizationId])
  const repositories = usePollingResource(async () => {
    const assets = projectId ? await loadOptions(securityApi.listAssets, { ...scope, project_id: projectId, status: 'active' }) : []
    return { projectId, items: assets.filter(asset => asset.type === 'repository') }
  }, [organizationId, projectId])
  const assets = !repositories.loading && !repositories.error && repositories.data?.projectId === projectId
    ? repositories.data.items : []
  const needsHead = missionType === 'github_repository_assessment'
  const head = usePollingResource(async () => needsHead && assetId ? {
    assetId, target: await securityApi.verifyGitHubAsset(assetId, scope),
  } : null, [needsHead, assetId, organizationId])
  const verified = !head.error && !head.loading && head.data?.assetId === assetId ? head.data.target : null
  const canSubmit = (!needsHead || verified) && assets.some(asset => asset.id === assetId) && objective.trim()

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function submit(event) {
    event.preventDefault()
    if (inFlight.current || !canSubmit) return
    inFlight.current = true
    setSubmitting(true)
    setSubmitError('')
    const payload = { project_id: projectId, asset_id: assetId, objective: objective.trim(), mission_type: missionType }
    if (needsHead) {
      const { repository_id, branch, commit } = verified
      payload.expected_target = { repository_id, branch, commit }
    }
    const signature = JSON.stringify(payload)
    try {
      if (!requestKeys.current.has(signature)) {
        // getRandomValues also works over HTTP when running the app on a LAN.
        const bytes = crypto.getRandomValues(new Uint8Array(16))
        requestKeys.current.set(signature, Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(''))
      }
      const mission = await securityApi.createMission(payload, requestKeys.current.get(signature), scope)
      if (mounted.current) navigate(`${missionPath}/${mission.id}${organizationQuery(organizationId)}`)
    } catch (error) {
      const message = getApiError(error, 'The mission could not be created. Try submitting again.')
      setSubmitError(typeof message === 'string' ? message : 'Check the mission fields and try again.')
    } finally {
      inFlight.current = false
      setSubmitting(false)
    }
  }

  return <Card title="Create mission">
    <ResourceState loading={projects.loading} error={projects.error} onRetry={projects.reload} noun="active projects" />
    {!projects.loading && !projects.error && (projects.data.length ? <>
      <form className="dashboard-inline-form mission-form" onSubmit={submit}>
        <label>Project
          <select required value={projectId} disabled={submitting} onChange={event => {
            setProjectId(event.target.value)
            setAssetId('')
          }}>
            <option value="">Select a project</option>
            {projects.data.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
        <label>Repository asset
          <select required value={assetId} disabled={submitting || !assets.length} onChange={event => setAssetId(event.target.value)}>
            <option value="">Select a repository</option>
            {assets.map(asset => <option key={asset.id} value={asset.id}>{asset.name} ({asset.target})</option>)}
          </select>
        </label>
        <label className="mission-objective">Objective
          <textarea required maxLength={1000} value={objective} disabled={submitting} onChange={event => setObjective(event.target.value)} />
        </label>
        <label>Assessment type
          <select value={missionType} disabled={submitting} onChange={event => setMissionType(event.target.value)}>
            {Object.entries(missionTitles).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
          </select>
        </label>
        {needsHead && assetId && <div><ResourceState {...head} onRetry={head.reload} noun="GitHub access"/>
          {verified && <p>Verified {verified.repository} · {verified.branch} · <code>{verified.commit}</code></p>}
          {verified && <button type="button" disabled={submitting} onClick={head.reload}>Verify again</button>}</div>}
        <button type="submit" className="btn-primary" disabled={submitting || !canSubmit}>{submitting ? 'Queueing…' : 'Queue mission'}</button>
      </form>
      {projectId && <ResourceState loading={repositories.loading} error={repositories.error} onRetry={repositories.reload} noun="repository assets" />}
      {projectId && repositories.data?.projectId === projectId && !repositories.loading && !repositories.error && !assets.length &&
        <p>This project has no active repository assets.</p>}
      {submitError && <p role="alert" className="form-error">{submitError}</p>}
    </> : <p>Create an active project before queueing a mission.</p>)}
  </Card>
}

function MissionWorkspace({ organizationId, canCreate }) {
  const [offset, setOffset] = useState(0)
  const { data, loading, error, reload } = usePollingResource(
    () => securityApi.listMissions({ ...organizationParams(organizationId), limit: pageSize, offset }), [organizationId, offset],
    { shouldPoll: page => page.items.some(mission => activeStatuses.has(mission.status)) })
  const page = data?.offset === offset ? data : null
  return <>
    {canCreate && <CreateMission organizationId={organizationId} />}
    <section className="mission-list" aria-label="Missions">
      <ResourceState loading={loading || (!page && !error)} error={error} onRetry={reload} noun="missions" />
      {!loading && !error && page && <>
        {page.items.length ? <div className="projects-grid">
          {page.items.map(mission => <Card key={mission.id} footer={
            <Link className="btn-secondary" to={`${missionPath}/${mission.id}${organizationQuery(organizationId)}`}>View mission</Link>
          }>
            <p>{mission.objective}</p>
            <MissionStatus status={mission.status} />
            <p>Updated {displayDate(mission.updated_at)}</p>
          </Card>)}
        </div> : <div className="empty-state"><h2>{offset ? 'No missions on this page' : 'No missions yet'}</h2></div>}
        {(offset > 0 || page.total > pageSize) && <nav className="project-tabs" aria-label="Mission pages">
          <button type="button" className="btn-secondary" disabled={offset === 0} onClick={() => setOffset(offset - pageSize)}>Previous</button>
          <button type="button" className="btn-secondary" disabled={offset + pageSize >= page.total || offset + pageSize > maxOffset} onClick={() => setOffset(offset + pageSize)}>Next</button>
        </nav>}
      </>}
    </section>
  </>
}

export default function MissionControl() {
  const user = useAuthStore(state => state.user)
  return <div className="projects-page">
    <h1 className="page-title">Mission Control</h1>
    <MissionWorkspace canCreate={user.role === USER_ROLES.ADMIN} />
  </div>
}

export function MissionDetail() {
  const { missionId } = useParams()
  const user = useAuthStore(state => state.user)
  const organizationId = null
  return <MissionRecord key={JSON.stringify([organizationId, missionId])} missionId={missionId} organizationId={organizationId} />
}
function MissionRecord({ missionId, organizationId }) {
  const params = organizationParams(organizationId)
  const role = useAuthStore(state => state.user?.role)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState('')
  const { data, loading, error, reload } = usePollingResource(
    () => securityApi.getMission(missionId, params), [missionId, organizationId],
    { shouldPoll: mission => activeStatuses.has(mission.status) })
  const mission = data
  const progress = mission?.orchestration
  const canManage = role === USER_ROLES.ADMIN
  const canCancel = canManage && activeStatuses.has(mission?.status) && !mission?.cancel_requested_at
  const scope = usePollingResource(async () => {
    if (!mission) return null
    const [project, asset] = await Promise.allSettled([
      securityApi.getProject(mission.project_id, params),
      securityApi.getAsset(mission.asset_id, params),
    ])
    return { missionId: mission.id, project: project.value, asset: asset.value }
  }, [mission?.id])
  const names = scope.data?.missionId === mission?.id ? scope.data : null

  async function cancel() {
    setCancelling(true)
    setCancelError('')
    try {
      await securityApi.cancelMission(missionId, params)
      reload()
    } catch (requestError) {
      const message = getApiError(requestError, 'The cancellation request failed. Try again.')
      setCancelError(typeof message === 'string' ? message : 'The cancellation request failed. Try again.')
    } finally {
      setCancelling(false)
    }
  }

  return <div className="projects-page mission-detail">
    <Link to={`${missionPath}${organizationQuery(organizationId)}`}>← Mission Control</Link>
    <h1 className="page-title">Mission details</h1>
    <ResourceState loading={loading || (!mission && !error)} error={error} onRetry={reload} noun="mission" />
    {!loading && !error && mission && <Card title={missionTitles[mission.mission_type] || 'Repository assessment'}>
      <MissionStatus status={mission.status} />
      <p>Updated {displayDate(mission.updated_at)}</p>
      <p className="mission-objective-text">{mission.objective}</p>
      <p>Project {organizationId ? names?.project?.name || mission.project_id
        : <Link to={`/dashboard/projects/${mission.project_id}/overview`}>{names?.project?.name || mission.project_id}</Link>}</p>
      <p>Repository asset {organizationId ? names?.asset?.name || mission.asset_id
        : <Link to={`/dashboard/assets/${mission.asset_id}`}>{names?.asset?.name || mission.asset_id}</Link>}</p>
      {names?.asset?.target && <p>{names.asset.target}</p>}
      {mission.source_commit && <p>Pinned commit <code>{mission.source_commit}</code></p>}
      {progress && <div aria-label="Mission task progress">
        <p>{progress.completed.length} of {progress.total_tasks} tasks complete</p>
        {progress.current_task && <p>Current task {missionTaskLabel(mission, progress.current_task)}</p>}
        {!!progress.completed.length && <ul>
          {progress.completed.map(task => <li key={task.task_id}>{missionTaskLabel(mission, task.task_id)}</li>)}
        </ul>}
      </div>}
      {mission.cancel_requested_at && activeStatuses.has(mission.status) && <p role="status">Cancellation requested</p>}
      {canCancel && <button type="button" className="btn-secondary" onClick={cancel} disabled={cancelling}>
        {cancelling ? 'Requesting cancellation…' : 'Cancel mission'}
      </button>}
      {cancelError && <p className="form-error" role="alert">{cancelError}</p>}
      <button type="button" className="btn-secondary" onClick={reload}>Refresh status</button>
    </Card>}
    {[fixtureScan, fixtureRemediation, githubScan].includes(mission?.mission_type) &&
      progress?.completed.some(task => task.task_id === 'assess') &&
      <MissionReport missionId={missionId} organizationId={organizationId} />}
    {mission?.mission_type === fixtureRemediation && progress?.completed.some(task => task.task_id === 'summarize') &&
      <MissionVerification missionId={missionId} organizationId={organizationId} />}
    {mission && (canManage || (role === USER_ROLES.SECURITY_ANALYST && mission.mission_type === githubScan)) &&
      <MissionActions mission={mission} organizationId={organizationId} onChange={reload} />}
  </div>
}

function missionTaskLabel(mission, task) {
  if (mission.mission_type === fixtureRemediation && task === 'summarize') return 'Verify proposed patch'
  if (mission.mission_type === githubScan && task === 'assess') return 'Scan pinned repository'
  return taskLabels[task] || task
}

function MissionVerification({ missionId, organizationId }) {
  const { data: report, loading, error, reload } = usePollingResource(
    () => securityApi.getMissionVerification(missionId, organizationParams(organizationId)), [missionId, organizationId],
  )
  const statuses = { verified: 'Verified', failed: 'Verification failed', inconclusive: 'Inconclusive' }
  return <Card title="Patch verification">
    <ResourceState loading={loading} error={error} onRetry={reload} noun="verification report" loaderVariant="report" />
    {!loading && !error && report && <>
      <strong>{statuses[report.status]}</strong>
      <p>{report.summary}</p>
      {report.proposal && <>
        <p>{report.proposal.summary}</p>
        <p>{report.proposal.expected_security_effect}</p>
        <details>
          <summary>View proposed patch</summary>
          <pre><code>{report.proposal.patch}</code></pre>
          <p>Patch SHA-256 <code>{report.patch_sha256}</code></p>
        </details>
      </>}
      {report.comparison && <p>Rule matches before: {report.comparison.before_finding_count}
        {' · '}After: {report.comparison.after_finding_count}</p>}
      {report.skipped_checks.map(item => <p key={item}>{item}</p>)}
      {report.publication_status === 'fixture_only' && <p>Publication is disabled for fixture missions.</p>}
    </>}
  </Card>
}

function MissionReport({ missionId, organizationId }) {
  const role = useAuthStore(state => state.user?.role)
  const canReview = [USER_ROLES.ADMIN, USER_ROLES.SECURITY_ANALYST].includes(role)
  const { data: report, loading, error, reload } = usePollingResource(
    () => securityApi.getMissionReport(missionId, organizationParams(organizationId)), [missionId, organizationId],
  )
  return <Card title="Scan report">
    <ResourceState loading={loading} error={error} onRetry={reload} noun="scan report" loaderVariant="report" />
    {!loading && !error && report && <>
      {report.repository && <p>{report.repository} · {report.branch}</p>}
      <p>Commit <code>{report.commit_sha}</code></p>
      <p>Semgrep {report.scanner_version} · {report.coverage.scanned.length} of {report.coverage.expected.length} files scanned</p>
      {report.coverage.excluded > 0 && <p>{report.coverage.excluded} entries excluded by the source filters</p>}
      {report.gaps.length > 0 && <div role="status">
        <p>Incomplete scan</p>
        <ul>{report.gaps.map(gap => <li key={gap}>{scanGaps[gap] || gap}</li>)}</ul>
      </div>}
      {report.observations.length > 0 ? <ul aria-label="Scanner observations">
        {report.observations.map((item, index) => <li key={`${item.path}:${item.start_line}:${item.rule_id}:${index}`}>
          <strong>{item.rule_id}</strong> · {item.severity} · {item.path}:{item.start_line}
          {item.message && <p>{item.message}</p>}
          <p>Evidence hash <code>{item.evidence_sha256}</code></p>
          {item.finding_id && <Link to={`/dashboard/findings?finding_id=${item.finding_id}`}>View finding</Link>}
          {canReview && report.status === 'complete' && item.finding_id &&
            <FindingReview item={item} commit={report.commit_sha} />}
        </li>)}
      </ul> : report.status === 'complete' && <p>No rule matches in the scanned files.</p>}
    </>}
  </Card>
}

function FindingReview({ item, commit }) {
  const [patch, setPatch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  async function prepare(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const remediation = await securityApi.createRemediation({
        finding_id: item.finding_id, expected_commit: commit, acknowledge_likely: true,
        summary: item.message, ...(patch.trim() && { patch }),
      })
      navigate(`/dashboard/remediation?remediation_id=${remediation.id}`)
    } catch (err) { setError(getApiError(err, 'Could not prepare this fix.')) }
    finally { setBusy(false) }
  }
  return <details className="mission-finding-review"><summary>Review for remediation</summary>
    <form onSubmit={prepare}>
      <label>Proposed patch (optional)
        <textarea value={patch} onChange={event => setPatch(event.target.value)} rows={4}
          maxLength={65536} placeholder={`Unified diff for ${item.path}`} />
      </label>
      <p>Leave the patch blank to use the configured remediation agent. Verification runs in an isolated copy.</p>
      <button type="submit" className="btn-secondary" disabled={busy}>{busy ? 'Saving…' : 'Request fix review'}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  </details>
}

function MissionActions({ mission, organizationId, onChange }) {
  const params = organizationParams(organizationId)
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState('')
  const active = activeStatuses.has(mission.status) && !mission.cancel_requested_at
  const { data, loading, error, reload } = usePollingResource(
    () => securityApi.listMissionActions(mission.id, params), [mission.id, organizationId, mission.status],
    { shouldPoll: () => active },
  )

  async function changeApproval(action, revoke) {
    setPending(true)
    setActionError('')
    try {
      if (revoke) {
        await securityApi.revokeMissionApproval(mission.id, action.operation, action.approval.id, action.digest, params)
      } else {
        await securityApi.approveMissionAction(mission.id, action.operation, action.digest, params)
      }
      reload()
      onChange()
    } catch (requestError) {
      const message = getApiError(requestError, 'The approval could not be updated.')
      setActionError(typeof message === 'string' ? message : 'The approval could not be updated.')
      reload()
    } finally {
      setPending(false)
    }
  }

  if (!loading && !error && !data?.length) return null
  return <Card title="Mission actions">
    <ResourceState loading={loading} error={error} onRetry={reload} noun="fixture actions" />
    {!loading && !error && <ul>
      {data.map(action => {
        const approval = action.approval
        const granted = approval && !approval.revoked_at && Date.parse(approval.expires_at) > Date.now()
        const current = active && mission.orchestration?.current_task === action.operation
        const waiting = current && action.decision.outcome === 'require_approval'
        return <li key={action.operation}>
          <strong>{missionTaskLabel(mission, action.operation)}</strong>
          <p>{action.result ? 'Completed' : granted ? 'Approved' : actionLabels[action.decision.outcome]}</p>
          {waiting && !granted && <button type="button" className="btn-primary" disabled={pending}
            onClick={() => changeApproval(action, false)}>Approve action</button>}
          {current && granted && !action.result && <button type="button" className="btn-secondary" disabled={pending}
            onClick={() => changeApproval(action, true)}>Revoke approval</button>}
        </li>
      })}
    </ul>}
    {actionError && <p className="form-error" role="alert">{actionError}</p>}
  </Card>
}
