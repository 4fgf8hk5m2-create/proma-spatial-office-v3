import { describe, expect, it } from 'vitest'
import { shouldPlayLoginEnter } from '../src/adapters/loginEnter'

describe('login enter motion', () => {
  it('skips the timeline when the user asked to reduce motion', () => {
    expect(shouldPlayLoginEnter(false)).toBe(true)
    expect(shouldPlayLoginEnter(true)).toBe(false)
  })
})
