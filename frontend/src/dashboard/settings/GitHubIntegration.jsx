import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowPathIcon, CodeBracketIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline'
import DashboardLoader from '@/components/ui/DashboardLoader'
import { securityApi, displayDate } from '@/services/securityApi'
import { getApiError } from '@/services/apiClient'
import { useAuthStore } from '@/stores/authStore'
import { USER_ROLES } from '@/constants/auth'

export default function GitHubIntegration() {
  const navigate = useNavigate()
  const role = useAuthStore(state => state.user?.role)
  const canManage = role === USER_ROLES.SECURITY_ANALYST || role === USER_ROLES.ADMIN
  const [integration, setIntegration] = useState(null)
  const [repositories, setRepositories] = useState([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [loadFailed, setLoadFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const connected = integration && integration.status !== 'disconnected'

  const load = useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    setError('')
    try {
      const connected = await securityApi.getGitHubIntegration()
      setIntegration(connected)
      if (connected && connected.status !== 'disconnected') setRepositories((await securityApi.listGitHubRepositories()).items || [])
      else setRepositories([])
    } catch (requestError) {
      setLoadFailed(true)
      setError(getApiError(requestError, 'GitHub connection details could not be loaded.'))
    }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const connect = async () => {
    setBusy('connect'); setError('')
    try {
      const result = await securityApi.connectGitHub()
      window.location.assign(result.installation_url)
    } catch (requestError) {
      setError(getApiError(requestError, 'The GitHub connection could not be started.'))
      setBusy('')
    }
  }

  const refresh = async () => {
    setBusy('refresh'); setError('')
    try { setRepositories((await securityApi.refreshGitHubRepositories()).items || []) }
    catch (requestError) { setError(getApiError(requestError, 'Repositories could not be refreshed.')) }
    finally { setBusy('') }
  }

  const toggleRepository = async repository => {
    setBusy(String(repository.repository_id)); setError('')
    try {
      const updated = await securityApi.authorizeGitHubRepository(repository.repository_id, !repository.authorized)
      setRepositories(items => items.map(item => item.repository_id === updated.repository_id ? updated : item))
      if (updated.baseline_mission_id) navigate(`/dashboard/missions/${updated.baseline_mission_id}`)
      else if (updated.baseline_error) setError(`Repository authorized. ${updated.baseline_error} Open its Overview slide to retry.`)
    } catch (requestError) { setError(getApiError(requestError, 'Repository access could not be updated.')) }
    finally { setBusy('') }
  }

  const disconnect = async () => {
    if (!window.confirm('Disconnect GitHub from this workspace? You will need to authorize its repositories again after reconnecting.')) return
    setBusy('disconnect')
    setError('')
    try {
      await securityApi.disconnectGitHub()
      setIntegration(null)
      setRepositories([])
    } catch (requestError) {
      setError(getApiError(requestError, 'GitHub could not be disconnected.'))
    } finally { setBusy('') }
  }

  return <section className="settings-card settings-card-wide github-settings" aria-labelledby="github-heading">
    <div className="settings-card-heading">
      <div className="settings-card-icon"><CodeBracketIcon /></div>
      <div className="github-heading-copy"><h2 id="github-heading">GitHub repositories</h2><p>{connected
        ? 'Authorizing a repository starts its first read-only scan of the default branch.'
        : 'Connect the HavoSec GitHub App to see the repositories you can authorize.'}</p></div>
      {!loading && <span className={`integration-status ${integration?.status || 'disconnected'}`}>{loadFailed ? 'Status unavailable' : integration?.status?.replace('_', ' ') || 'Not connected'}</span>}
    </div>
    {error && <p className="form-error integration-error" role="alert"><ExclamationTriangleIcon className="icon-sm" /> {error}</p>}
    {loading ? <DashboardLoader label="Checking GitHub connection…" /> : (!connected ? <div className="integration-empty">
      {loadFailed ? <button type="button" className="settings-secondary-button" onClick={load}>Check connection again</button> : <>
        <div>
          <p>GitHub will ask you to sign in if needed. Complete any requested repository permissions there to return to HavoSec.</p>
        </div>
        {canManage && <button type="button" className="settings-primary-button" disabled={Boolean(busy)} onClick={connect}>{busy === 'connect' ? 'Opening GitHub…' : 'Connect GitHub'}</button>}
      </>}
    </div> : <>
      <div className="integration-meta"><span><strong>Account</strong>{integration.account_login}</span><span><strong>Installation</strong>#{integration.installation_id}</span><span><strong>Last synced</strong>{displayDate(integration.last_synced_at)}</span></div>
      <div className="integration-toolbar"><div><strong>Repository access</strong><p>{repositories.filter(item => item.authorized).length} of {repositories.length} repositories authorized</p></div>{canManage && <><button type="button" className="settings-secondary-button" onClick={connect} disabled={Boolean(busy)}>Reconnect</button><button type="button" className="settings-secondary-button" onClick={refresh} disabled={Boolean(busy)}><ArrowPathIcon className={`icon-sm ${busy === 'refresh' ? 'is-spinning' : ''}`} /> Refresh</button></>}</div>
      {canManage && <button type="button" className="settings-secondary-button" disabled={Boolean(busy)} onClick={disconnect}>
        {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect GitHub'}
      </button>}
      <div className="repository-access-list">{repositories.length ? repositories.map(repository => (
        <div className="repository-access-row" key={repository.repository_id}>
          <span><strong>{repository.full_name}</strong><small>{repository.default_branch} · {repository.private ? 'Private' : 'Public'}</small></span>
          {repository.connection_status !== 'active' && !repository.authorized ? <span>Unavailable on GitHub</span>
            : repository.authorized && !canManage ? <span>Authorized</span>
              : canManage && <button type="button" className="settings-secondary-button" disabled={Boolean(busy)}
                aria-label={`${repository.authorized ? 'Unauthorize' : 'Authorize'} ${repository.full_name}`}
                onClick={() => toggleRepository(repository)}>
                {busy === String(repository.repository_id) ? 'Saving…' : repository.authorized ? 'Unauthorize' : 'Authorize and scan'}
              </button>}
        </div>
      )) : <p>No repositories were returned by this installation.</p>}</div>
      <p className="settings-helper">Disconnect GitHub to remove access from this workspace. Manage the app installation itself on GitHub.</p>
    </>)}
  </section>
}
