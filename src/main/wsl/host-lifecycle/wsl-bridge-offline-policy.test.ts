import { afterEach, describe, expect, it, vi } from 'vitest'
import { wslHostRunRefusal } from './wsl-host-add-admission'
import { wslHostFocusRefused } from './wsl-host-switch-off-gate'
import { configureWslBridgeOfflinePolicy } from './wsl-host-gate'
import type { WslHostDeploymentRecord } from '../../../shared/remote-runtime/host-store/wsl-host-deployment-store'
import {
  resetWslBridgeOfflineForTests,
  WslBridgeOfflinePolicy,
  wslBridgeOffline,
  wslMoveAutoMoveBucket
} from './wsl-bridge-offline-policy'

const SYNTHETIC_INSTALLS = {
  0: 'synthetic-install-79',
  7: 'synthetic-install-129',
  24: 'synthetic-install-33',
  25: 'synthetic-install-59',
  99: 'synthetic-install-8'
} as const

function resolve(
  installId: string | undefined,
  automaticMovesEnabled: (() => boolean) | null = () => true
): boolean {
  return new WslBridgeOfflinePolicy(installId).resolve({
    gateOpen: true,
    optedIn: true,
    automaticMovesEnabled
  })
}

describe('the bridge offline rollout policy', () => {
  afterEach(() => {
    resetWslBridgeOfflineForTests()
    vi.unstubAllEnvs()
  })

  it('keeps the upstream bucket and admits only installations below the 25 percent boundary', () => {
    for (const [bucket, installId] of Object.entries(SYNTHETIC_INSTALLS)) {
      expect(wslMoveAutoMoveBucket(installId)).toBe(Number(bucket))
    }
    expect(wslMoveAutoMoveBucket(undefined)).toBeNull()
    expect(resolve(SYNTHETIC_INSTALLS[24])).toBe(true)
    expect(resolve(SYNTHETIC_INSTALLS[25])).toBe(false)
  })

  it('fails closed without opt-in or a real automatic-move owner', () => {
    expect(
      new WslBridgeOfflinePolicy(SYNTHETIC_INSTALLS[0]).resolve({
        gateOpen: true,
        optedIn: false,
        automaticMovesEnabled: () => true
      })
    ).toBe(false)
    expect(resolve(SYNTHETIC_INSTALLS[0], null)).toBe(false)
    expect(resolve(undefined)).toBe(false)
    expect(
      new WslBridgeOfflinePolicy(undefined, 100).resolve({
        gateOpen: true,
        optedIn: true,
        automaticMovesEnabled: () => true
      })
    ).toBe(true)
  })

  it('narrows with live policy and never switches back on mid-run', () => {
    const policy = new WslBridgeOfflinePolicy(SYNTHETIC_INSTALLS[7])
    policy.noteLivePolicy(true)
    expect(
      policy.resolve({
        gateOpen: true,
        optedIn: true,
        automaticMovesEnabled: () => true
      })
    ).toBe(true)
    policy.noteLivePolicy(7)
    expect(policy.isEnabled()).toBe(false)
    policy.noteLivePolicy(true)
    expect(policy.isEnabled()).toBe(false)
  })

  it('turns off for the run when automatic movement narrows or its policy is rejected', () => {
    let automaticMoves = true
    const policy = new WslBridgeOfflinePolicy(SYNTHETIC_INSTALLS[0])
    expect(
      policy.resolve({
        gateOpen: true,
        optedIn: true,
        automaticMovesEnabled: () => automaticMoves
      })
    ).toBe(true)
    automaticMoves = false
    expect(policy.isEnabled()).toBe(false)
    automaticMoves = true
    expect(policy.isEnabled()).toBe(false)

    const rejected = new WslBridgeOfflinePolicy(SYNTHETIC_INSTALLS[0])
    rejected.noteLivePolicyRejected()
    rejected.noteLivePolicy(true)
    expect(
      rejected.resolve({
        gateOpen: true,
        optedIn: true,
        automaticMovesEnabled: () => true
      })
    ).toBe(false)
    rejected.noteLivePolicyRejected()
    rejected.noteLivePolicy(true)
    expect(rejected.isEnabled()).toBe(false)

    const rejectedLive = new WslBridgeOfflinePolicy(SYNTHETIC_INSTALLS[0])
    expect(
      rejectedLive.resolve({
        gateOpen: true,
        optedIn: true,
        automaticMovesEnabled: () => true
      })
    ).toBe(true)
    rejectedLive.noteLivePolicyRejected()
    rejectedLive.noteLivePolicy(true)
    expect(rejectedLive.isEnabled()).toBe(false)
  })

  it('stays off in a backend core and on other platforms, and preserves access without a move owner', () => {
    vi.stubEnv('MIO_INTERNAL_WSL_HOSTS', '1')
    const store = {
      getSettings: () => ({
        experimentalWslHosts: true,
        telemetry: { installId: SYNTHETIC_INSTALLS[0] }
      })
    }
    expect(
      configureWslBridgeOfflinePolicy({
        store,
        platform: 'win32',
        desktopLauncher: false,
        automaticMovesEnabled: () => true
      })
    ).toBe(false)
    expect(wslBridgeOffline()).toBe(false)
    resetWslBridgeOfflineForTests()
    expect(
      configureWslBridgeOfflinePolicy({
        store,
        platform: 'linux',
        desktopLauncher: true,
        automaticMovesEnabled: () => true
      })
    ).toBe(false)
    resetWslBridgeOfflineForTests()
    expect(
      configureWslBridgeOfflinePolicy({
        store,
        platform: 'win32',
        desktopLauncher: true,
        automaticMovesEnabled: null
      })
    ).toBe(false)
    expect(wslHostRunRefusal({ hasServerFiles: () => true, isEnabled: () => false })).toBeNull()
  })

  it('with a real move owner, the switch off means off for run and focus gates', () => {
    vi.stubEnv('MIO_INTERNAL_WSL_HOSTS', '1')
    const store = {
      getSettings: () => ({
        experimentalWslHosts: true,
        telemetry: { installId: SYNTHETIC_INSTALLS[0] }
      })
    }
    expect(
      configureWslBridgeOfflinePolicy({
        store,
        platform: 'win32',
        desktopLauncher: true,
        automaticMovesEnabled: () => true
      })
    ).toBe(true)
    expect(wslBridgeOffline()).toBe(true)
    expect(wslHostRunRefusal({ hasServerFiles: () => true, isEnabled: () => false })).toMatchObject(
      { kind: 'disabled' }
    )
    expect(wslHostRunRefusal({ hasServerFiles: () => true, isEnabled: () => true })).toBeNull()
    const record: WslHostDeploymentRecord = {
      kind: 'wsl',
      distro: 'Ubuntu',
      localPort: 1,
      remotePort: 2,
      environmentId: 'wsl:ubuntu',
      createdAt: 1
    }
    expect(
      wslHostFocusRefused(
        { deps: { isEnabled: () => false }, ready: new Map([['ubuntu', 1]]) },
        record
      )
    ).toBe(true)
  })
})
