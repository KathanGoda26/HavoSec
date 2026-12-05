import React, { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { GlobeAltIcon } from '@heroicons/react/24/outline'
import { USER_ROLES } from '@/constants/auth'
import { useAuthStore } from '@/stores/authStore'
import usePollingResource from '@/hooks/usePollingResource'
import ResourceState from '@/components/ui/ResourceState'
import { securityApi, displayDate } from '@/services/securityApi'
import { getApiError } from '@/services/apiClient'
import './surfaceReview.css'

const platforms = {
  website: 'Website',
  web_app: 'Web application',
  android: 'Android application',
  ios: 'iOS application',
}
const resultLabels = { pass: 'Passed', attention: 'Needs attention', unknown: 'Unassessed' }
const isMobile = kind => kind === 'android' || kind === 'ios'
const roleMayManage = role => [USER_ROLES.ADMIN, USER_ROLES.SECURITY_ANALYST].includes(role)
function newRequestId() {
  if (crypto.randomUUID) return crypto.randomUUID()
  // Local development can also use HTTP on a LAN hostname.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
function message(error) {
  const detail = getApiError(error, 'The request could not be completed. Try again.')
  return typeof detail === 'string' ? detail : 'Check the asset details and try again.'
}

export function SurfaceRegistration() {
  const navigate = useNavigate()
  const role = useAuthStore(s => s.user?.role)
  const [kind, setKind] = useState('website')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!roleMayManage(role)) return null
  async function submit(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const asset = await securityApi.registerSurface({ kind, name: data.get('name').trim(), target: data.get('target').trim() })
      navigate(`/dashboard/overview?asset=${asset.id}`)
    } catch (err) { setError(message(err)) }
    finally { setBusy(false) }
  }
  return <section className="settings-card settings-card-wide" aria-labelledby="surface-register">
    <div className="settings-card-heading"><div className="settings-card-icon"><GlobeAltIcon /></div>
      <h2 id="surface-register">Websites and applications</h2></div>
    <form className="surface-form" onSubmit={submit}>
      <label>Asset type<select value={kind} onChange={e => { setKind(e.target.value); setError('') }}>
        {Object.entries(platforms).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Asset name<input name="name" required maxLength={200} placeholder="Customer portal" /></label>
      <label>{isMobile(kind) ? kind === 'android' ? 'Package name' : 'Bundle identifier' : 'Public page URL'}
        <input key={kind} name="target" required maxLength={isMobile(kind) ? 255 : 2000}
          placeholder={isMobile(kind) ? 'com.company.app' : 'https://portal.company.com/'} />
      </label>
      <button type="submit" className="settings-primary-button" disabled={busy}>{busy ? 'Adding…' : 'Add asset'}</button>
    </form>
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>
}

export function SurfaceReview({ asset }) {
  const kind = asset.type === 'domain' ? 'website' : asset.metadata?.assessment_kind || 'web_app'
  const canManage = roleMayManage(useAuthStore(s => s.user?.role))
  const navigate = useNavigate()
  const history = usePollingResource(() => securityApi.listConfigurationReviews(asset.id), [asset.id])
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef(null)
  const mobile = isMobile(kind)
  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      let configuration
      if (mobile) {
        if (!file || file.size > 262144 || file.size === 0) throw new Error('Select a UTF-8 XML file up to 256 KiB.')
        configuration = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
      }
      requestId.current ||= newRequestId()
      const run = await securityApi.reviewConfiguration(asset.id, { request_id: requestId.current, configuration })
      requestId.current = null
      navigate(`/dashboard/security-runs/${run.id}`)
    } catch (err) {
      setError(err.isAxiosError ? message(err) : err.message || 'The release file could not be read.')
    } finally { setBusy(false) }
  }
  return <section className="hs-overview-panel surface-review" aria-labelledby="surface-review-title">
    <h2 id="surface-review-title">{platforms[kind]} configuration review</h2>
    <p>{mobile ? 'Use the built release configuration to check its security settings.' :
      'Check the public page’s transport and response headers. Redirect destinations can be reviewed as separate URLs.'}</p>
    {canManage && asset.status === 'active' && <form onSubmit={submit} className="surface-form">
      {mobile && <label>{kind === 'ios' ? 'Release Info.plist (XML)' : 'Merged release AndroidManifest.xml'}
        <input type="file" accept={kind === 'ios' ? '.plist,.xml' : '.xml'} required disabled={busy}
          onChange={e => { setFile(e.target.files[0]); requestId.current = null; setError('') }} />
      </label>}
      <button type="submit" className="btn-primary" disabled={busy || (mobile && !file)}>
        {busy ? 'Checking configuration…' : 'Run configuration check'}
      </button>
    </form>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <ResourceState {...history} onRetry={history.reload} noun="configuration reviews" />
    {!history.loading && !history.error && (history.data?.length ? <ul className="hs-overview-list">
      {history.data.map(run => <li key={run.id}><Link to={`/dashboard/security-runs/${run.id}`}>
        {displayDate(run.completed_at)}</Link><span>{run.status === 'failed' ? 'Check incomplete' :
          `${run.summary.normalized_findings} need attention`}</span></li>)}
    </ul> : <p className="hs-overview-empty">No configuration reviews yet.</p>)}
  </section>
}

export function SurfaceReport({ summary }) {
  return <section className="hs-overview-panel surface-review"><h2>Configuration checks</h2>
    <p>{summary.coverage}</p><p>{summary.target}{summary.http_status && ` · HTTP ${summary.http_status}`}</p>
    {summary.file_sha256 && <p>Configuration SHA-256 <code>{summary.file_sha256}</code></p>}
    <ul className="surface-results">{summary.checks.map(item => <li key={item.rule}>
      <div><strong>{item.title}</strong><span data-outcome={item.outcome}>{resultLabels[item.outcome]}</span></div>
      <p>{item.detail}</p>{item.outcome === 'attention' && <p><strong>Suggested fix</strong> · {item.recommendation}</p>}
    </li>)}</ul>
  </section>
}
