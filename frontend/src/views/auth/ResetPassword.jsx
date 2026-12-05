import AccountPanel from './AccountPanel'
import React, { useState, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import apiClient from '@/services/apiClient'
import DynamicSEO from '@/components/DynamicSEO'

function ResetPassword() {
  const location = useLocation()

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(true)
  const [tokenError, setTokenError] = useState(false)
  const [token, setToken] = useState('')

  useEffect(() => {
    const queryParams = new URLSearchParams(location.search)
    const tokenVal = queryParams.get('token')

    let active = true
    setChecking(true)
    setTokenError(false)
    if (!tokenVal) {
      setTokenError(true)
      setChecking(false)
      return
    }

    setToken(tokenVal)

    // Verify token is valid
    async function verifyToken() {
      try {
        await apiClient.post('/auth/verify-reset-token', {
          token: tokenVal,
        })
      } catch (err) {
        if (active) setTokenError(true)
      } finally {
        if (active) setChecking(false)
      }
    }

    verifyToken()
    return () => { active = false }
  }, [location.search])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')

    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters')
      return
    }

    setIsLoading(true)

    try {
      await apiClient.post('/auth/reset-password', {
        token,
        newPassword: password,
      })
      setIsSuccess(true)
    } catch (err) {
      setError(
        err.response?.data?.detail ||
        'Failed to reset password. Please try again.'
      )
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <AccountPanel title={tokenError ? 'Link unavailable' : isSuccess ? 'Password updated' : 'Set a new password'}
      description={tokenError || isSuccess ? '' : 'Choose a password for your HavoSec workspace.'}>
      <DynamicSEO page="reset-password" />
        {/* Invalid Token State */}
        {checking ? <p role="status">Checking your reset link…</p> : tokenError ? (
          <div className="account-result" data-testid="token-error">

            <p>This password reset link is invalid or has expired.</p>
            <Link to="/auth/forgot-password" className="action-link">
              Request New Link
            </Link>
          </div>
        ) : isSuccess ? (
          /* Success State */
          <div className="account-result" data-testid="success-message">

            <p>
              Your password has been changed. You can now log in with your new
              password.
            </p>
            <Link to="/auth/login" className="action-link">
              Go to Login
            </Link>
          </div>
        ) : (
          /* Form State */
          <form
            onSubmit={handleSubmit}
            className="auth-form"
            data-testid="reset-password-form"
          >
            <div className="form-group">
              <label htmlFor="password">New Password</label>
              <input
                id="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                type="password" autoComplete="new-password"
                placeholder="Enter new password"
                required
                minLength={8}
                disabled={isLoading}
                data-testid="password-input"
              />
              <small className="field-hint">Minimum 8 characters</small>
            </div>

            <div className="form-group">
              <label htmlFor="confirmPassword">Confirm Password</label>
              <input
                id="confirmPassword"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                type="password" autoComplete="new-password"
                placeholder="Confirm new password"
                required
                disabled={isLoading}
                data-testid="confirm-password-input"
              />
            </div>

            {error && (
              <div role="alert" className="error-message" data-testid="error-message">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="submit-btn"
              disabled={isLoading}
              data-testid="submit-btn"
            >
              {isLoading && <span className="loading-spinner"></span>}
              {isLoading ? 'Resetting...' : 'Reset Password'}
            </button>
          </form>
        )}
    </AccountPanel>
  )
}

export default ResetPassword
