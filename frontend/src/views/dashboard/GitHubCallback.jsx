import React, { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { securityApi } from '@/services/securityApi'
import { getApiError } from '@/services/apiClient'
import DashboardLoader from '@/components/ui/DashboardLoader'

const integrationsPath = '/dashboard/settings?section=integrations'

export default function GitHubCallback() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const pending = useRef(null)
  const state = params.get('state')
  const installationId = params.get('installation_id')
  useEffect(() => {
    if (!state || !installationId) {
      setError('Start a new connection from HavoSec, then save repository access on GitHub and let GitHub return you to this page.')
      return
    }
    let active = true
    if (pending.current?.state !== state || pending.current?.installationId !== installationId) {
      pending.current = { state, installationId, result: securityApi.completeGitHubConnection({ state, installation_id: installationId }) }
    }
    pending.current.result.then(() => {
      if (!active) return
      navigate(integrationsPath, { replace: true })
    }).catch(requestError => active && setError(getApiError(requestError, 'The GitHub installation could not be connected.')))
    return () => { active = false }
  }, [navigate, state, installationId])
  if (!error) return <DashboardLoader label="Verifying GitHub connection…" fullPage />

  return (
    <div className="route-loading" role="alert">
      <div className="auth-unavailable-card">
        <span className="auth-unavailable-label">GitHub integration</span>
        <h1>Connection needs attention</h1>
        <p>{error}</p>
        <button type="button" className="auth-retry-button" onClick={() => navigate(integrationsPath, { replace: true })}>
          Return to App integrations
        </button>
      </div>
    </div>
  )
}
