import React from 'react'
import { getApiError } from '@/services/apiClient'
import DashboardLoader from './DashboardLoader'

export default function ResourceState({ loading, error, onRetry, noun = 'data', loaderVariant }) {
  if (loading) return <DashboardLoader label={`Loading ${noun}…`} variant={loaderVariant} />
  if (!error) return null
  return <div className="empty-state" role="alert">
    <h2>Unable to load {noun}</h2>
    <p>{getApiError(error, `The ${noun} could not be loaded.`)}</p>
    <button type="button" className="btn-secondary" onClick={onRetry}>Try again</button>
  </div>
}
