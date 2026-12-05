import { describe, expect, it } from 'vitest'
import { normalizeRole, USER_ROLES } from './auth'

describe('authentication roles', () => {
  it('normalizes compatible legacy roles', () => {
    expect(normalizeRole('user')).toBe(USER_ROLES.VIEWER)
    expect(normalizeRole('viewer')).toBe(USER_ROLES.VIEWER)
  })

  it('does not elevate missing roles', () => {
    expect(normalizeRole()).toBe(USER_ROLES.VIEWER)
  })
})
