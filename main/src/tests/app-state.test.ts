import { describe, it, expect, beforeEach } from 'vitest'
import {
  getCliValidationResult,
  setCliValidationResult,
  setCliValidationPromise,
  waitForCliValidationResult,
} from '../app-state'

describe('app-state cli validation coordination', () => {
  beforeEach(() => {
    setCliValidationResult(null)
    setCliValidationPromise(null)
  })

  it('returns cached validation result immediately when already populated', async () => {
    setCliValidationResult({ status: 'valid' })
    await expect(waitForCliValidationResult()).resolves.toEqual({
      status: 'valid',
    })
    expect(getCliValidationResult()).toEqual({ status: 'valid' })
  })

  it('waits for in-flight startup validation promise before returning result', async () => {
    let resolveStartup!: () => void
    const startupPromise = new Promise<void>((resolve) => {
      resolveStartup = resolve
    })
    setCliValidationPromise(startupPromise)

    const pending = waitForCliValidationResult()
    setCliValidationResult({
      status: 'symlink-tampered',
      target: '/usr/local/bin/thv',
    })
    resolveStartup()

    await expect(pending).resolves.toEqual({
      status: 'symlink-tampered',
      target: '/usr/local/bin/thv',
    })
  })

  it('returns null safely when startup validation rejects', async () => {
    setCliValidationPromise(Promise.reject(new Error('boom')))
    await expect(waitForCliValidationResult()).resolves.toBeNull()
  })
})
