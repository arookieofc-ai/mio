import { describe, expect, it, vi } from 'vitest'
import type { PrepareCodexSessionResume } from './types'
import {
  bindCodexResumeDispatchValidator,
  prepareCodexResumeHome,
  shouldSkipCodexResumePrep
} from './codex-resume'

const SESSION = { key: 'session_id' as const, id: '00000000-0000-4000-8000-000000001490' }

describe('shouldSkipCodexResumePrep', () => {
  it('skips adopted, attach-only, non-Codex, and sessionless requests synchronously', () => {
    const base = {
      preAdopted: false,
      launchAgent: 'codex' as const,
      resumeProviderSession: SESSION,
      provider: {}
    }
    expect(shouldSkipCodexResumePrep({ ...base, preAdopted: true })).toBe(true)
    expect(shouldSkipCodexResumePrep({ ...base, attachOnlyView: true })).toBe(true)
    expect(shouldSkipCodexResumePrep({ ...base, launchAgent: 'claude' })).toBe(true)
    expect(shouldSkipCodexResumePrep({ ...base, resumeProviderSession: undefined })).toBe(true)
    expect(shouldSkipCodexResumePrep(base)).toBe(false)
  })

  it('short-circuits for a live attached PTY and verifies daemon liveness before skipping', async () => {
    const base = {
      preAdopted: false,
      launchAgent: 'codex' as const,
      resumeProviderSession: SESSION,
      reattachCandidate: true,
      sessionId: 'pty-1'
    }
    const hasPty = vi.fn(() => true)
    expect(shouldSkipCodexResumePrep({ ...base, provider: { hasPty } })).toBe(true)
    expect(hasPty).toHaveBeenCalledWith('pty-1')

    const liveProbe = vi.fn(async (): Promise<boolean | null> => true)
    const live = shouldSkipCodexResumePrep({ ...base, provider: { probePtyLiveness: liveProbe } })
    expect(live).toBeInstanceOf(Promise)
    await expect(live).resolves.toBe(true)

    await expect(
      shouldSkipCodexResumePrep({
        ...base,
        provider: { probePtyLiveness: async () => false }
      })
    ).resolves.toBe(false)
    await expect(
      shouldSkipCodexResumePrep({
        ...base,
        provider: { probePtyLiveness: async () => null }
      })
    ).resolves.toBe(false)
    await expect(
      shouldSkipCodexResumePrep({
        ...base,
        provider: {
          probePtyLiveness: async () => {
            throw new Error('unreachable')
          }
        }
      })
    ).resolves.toBe(false)
  })
})

describe('Codex resume dispatch binding', () => {
  it('validates immediately and again before provider dispatch', () => {
    const validate = vi.fn()
    const resumeHome = {
      outcome: 'resume' as const,
      codexHomePath: '/account-b',
      validateDispatch: validate
    }
    const bound = bindCodexResumeDispatchValidator(resumeHome, '/account-b')
    expect(validate).toHaveBeenCalledWith('/account-b')
    bound?.()
    expect(validate).toHaveBeenCalledTimes(2)
    expect(
      bindCodexResumeDispatchValidator(
        { outcome: 'resume', codexHomePath: '/account-b' },
        '/account-b'
      )
    ).toBeUndefined()
  })

  it('preserves an explicit false useSelectedAccount selection', async () => {
    let received: Parameters<PrepareCodexSessionResume>[0] | undefined
    const prepare: PrepareCodexSessionResume = async (args) => {
      received = args
      return null
    }
    prepareCodexResumeHome(prepare, {
      launchAgent: 'codex',
      providerSession: SESSION,
      target: { runtime: 'host' },
      useSelectedAccount: false
    })
    await Promise.resolve()
    expect(received?.useSelectedAccount).toBe(false)

    prepareCodexResumeHome(prepare, {
      launchAgent: 'codex',
      providerSession: SESSION,
      target: { runtime: 'host' }
    })
    await Promise.resolve()
    expect(received && 'useSelectedAccount' in received).toBe(false)
  })
})
