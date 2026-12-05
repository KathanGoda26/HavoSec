import { expect, it, vi } from 'vitest'
import apiClient from '@/services/apiClient'

it('keeps the login form mounted while credentials are checked and returns a retry message', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null })
  const { useAuthStore } = await import('./authStore')
  let rejectLogin
  const post = vi.spyOn(apiClient, 'post').mockImplementation(() => new Promise((_, reject) => {
    rejectLogin = reject
  }))
  try {
    await useAuthStore.getState().initialize()
    const result = useAuthStore.getState().login({ email: 'example@example.com', password: 'wrong' })
    expect(useAuthStore.getState()).toMatchObject({ isInitialized: true, isInitializing: false })
    rejectLogin({ response: { status: 401 } })
    await expect(result).resolves.toEqual({ success: false, error: 'Incorrect email or password. Please try again.' })
  } finally {
    post.mockRestore()
    vi.unstubAllGlobals()
  }
})
