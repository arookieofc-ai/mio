import { afterEach, describe, expect, it } from 'vitest'
import { runWslListProbe, setWslListRunner } from './wsl-exe-process'

describe('runWslListProbe', () => {
  afterEach(() => {
    setWslListRunner(undefined)
  })

  it('asks again when a running-distro list answer was late', async () => {
    let calls = 0
    setWslListRunner(async () => ({
      code: 0,
      signal: null,
      stdout: calls++ === 0 ? 'stale' : 'fresh',
      stderr: '',
      timedOut: false,
      sinceStartMs: calls === 1 ? 1_500 : 50
    }))

    const result = await runWslListProbe({ program: 'wsl.exe', timeoutMs: 5_000 }, 10_000)

    expect(calls).toBe(2)
    expect(result.stdout).toBe('fresh')
  })
})
