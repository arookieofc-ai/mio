import { describe, expect, it } from 'vitest'
import { describeRelayHostListing } from './mobile-relay-host-descriptions'
import type { MobileDesktopRelayHostListing } from './mobile-desktop-relay-hosts'

function describedHost(environment: MobileDesktopRelayHostListing) {
  return describeRelayHostListing({
    environments: [environment],
    statusByEnvironmentId: new Map(),
    sshTargetLabels: new Map(),
    sshConnectionStates: new Map()
  })[0]
}

describe('describeRelayHostListing WSL marker', () => {
  it('marks the desktop’s own WSL host with its distro, including while stopped', () => {
    expect(
      describedHost({
        id: 'wsl:ubuntu-24.04',
        name: 'Ubuntu',
        pairingRevision: 1,
        runtimeId: 'rt-wsl',
        stoppedOnDesktop: true
      })
    ).toMatchObject({ stoppedOnDesktop: true, wsl: { distro: 'ubuntu-24.04' } })
  })

  it('leaves another server unmarked', () => {
    expect(
      describedHost({
        id: 'env-ssh',
        name: 'Build box',
        pairingRevision: 1,
        runtimeId: 'rt-ssh'
      })
    ).not.toHaveProperty('wsl')
  })
})
