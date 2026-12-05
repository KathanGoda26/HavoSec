import AccountPanel from './AccountPanel'
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import apiClient from '@/services/apiClient'
import DynamicSEO from '@/components/DynamicSEO'

function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!email) {
      setError('Please enter your email address')
      return
    }

    setIsLoading(true)
    setError('')

    try {
      await apiClient.post('/auth/forgot-password', { email })
      setIsSuccess(true)
    } catch {
      setError("Password recovery is unavailable. Please try again later.")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <AccountPanel title={isSuccess ? 'Check your inbox' : 'Forgot password?'}
      description={isSuccess ? '' : 'Enter your workspace email to receive a reset link.'}>
      <DynamicSEO page="forgot-password" />
        {/* Success State */}
        {isSuccess ? (
          <div className="account-result" data-testid="success-message">

            <p>
              If an account exists with {email}, we've sent a password reset
              link.
            </p>
            <p className="text-muted mt-2">The link will expire in 1 hour.</p>
            <Link to="/auth/login" className="back-link">
              Back to Login
            </Link>
          </div>
        ) : (
          /* Form State */
          <form
            onSubmit={handleSubmit}
            className="auth-form"
            data-testid="forgot-password-form"
          >
            <div className="form-group">
              <label htmlFor="email">Email Address</label>
              <input
                id="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                type="email" autoComplete="email"
                placeholder="Enter your email"
                required
                disabled={isLoading}
                data-testid="email-input"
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
              {isLoading ? 'Sending...' : 'Send Reset Link'}
            </button>

            <div className="auth-links">
              <Link to="/auth/login">Back to Login</Link>
            </div>
          </form>
        )}
    </AccountPanel>
  )
}

export default ForgotPassword
