import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import usePollingResource from '@/hooks/usePollingResource'
import ResourceState from '@/components/ui/ResourceState'
import apiClient from '@/services/apiClient'
import { useAuthStore } from '@/stores/authStore'

export default function CompanyAdmin() {
  const user = useAuthStore(state => state.user)
  const logout = useAuthStore(state => state.logout)
  const navigate = useNavigate()
  const overview = usePollingResource(async () => (await apiClient.get('/admin/dashboard')).data, [user.id])
  const policy = usePollingResource(async () => (await apiClient.get('/integrations/github/scan-policy')).data, [user.id])
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  async function changePolicy(mode) {
    setSaving(true)
    setFeedback('')
    try {
      await apiClient.put('/integrations/github/scan-policy', { mode })
      policy.reload()
      setFeedback('Scan policy saved.')
    } catch { setFeedback('Could not save the scan policy. Try again.') }
    finally { setSaving(false) }
  }
  return <main className="projects-page">
    <h1>Company administration</h1>
    {user.company && <p>{user.company}</p>}
    <ResourceState {...overview} onRetry={overview.reload} noun="company overview" />
    {overview.data && <dl>
      <dt>Projects</dt><dd>{overview.data.projects}</dd>
      <dt>Assets</dt><dd>{overview.data.assets}</dd>
    </dl>}
    <section aria-labelledby="github-policy-title">
      <h2 id="github-policy-title">GitHub repository scans</h2>
      <ResourceState {...policy} onRetry={policy.reload} noun="scan policy" />
      {policy.data && !policy.loading && !policy.error && <label>Read-only scan policy{' '}
        <select value={policy.data.mode} disabled={saving} onChange={e => changePolicy(e.target.value)}>
          <option value="deny">Disabled</option>
          <option value="require_approval">Require approval before scanning</option>
          <option value="allow">Scan authorized repositories automatically</option>
        </select>
      </label>}
      <p role="status">{feedback}</p>
    </section>
    <button onClick={() => { logout(); navigate('/auth/login', { replace: true }) }}>Sign out</button>
  </main>
}
