import { describe, expect, it } from 'vitest'
import type { MiodWslDeploymentLink } from '../../../../../shared/remote-runtime/host-catalog/wsl-host-deployment-link'
import type { PublicKnownRuntimeEnvironment } from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { publicRuntimeEnvironment } from '@/runtime/rpc/testing/paired-runtime-environment-test-fixture'
import { classifyPeerReplacements } from './runtime-environment-peer-replacement'

const DISTRO_ID = '12345678-1234-1234-1234-123456789abc'
const OTHER_DISTRO_ID = 'abcdefab-1234-1234-1234-abcdefabcdef'

function deployment(
  distro: string,
  distroId?: string,
  ports: { localPort: number; remotePort: number } = { localPort: 61000, remotePort: 7100 }
): MiodWslDeploymentLink {
  return {
    kind: 'wsl',
    distro,
    ...(distroId ? { distroId } : {}),
    ...ports
  }
}

function wslHost(
  id: string,
  revision: number,
  distroLink: MiodWslDeploymentLink
): PublicKnownRuntimeEnvironment {
  return publicRuntimeEnvironment({
    id,
    createdAt: revision,
    pairingRevision: revision,
    hostKeyFingerprint: 'host-key',
    miodDeployment: distroLink
  })
}

function rotated(
  id: string,
  before: PublicKnownRuntimeEnvironment,
  after: PublicKnownRuntimeEnvironment
) {
  return classifyPeerReplacements([before], [after], [id])
}

describe('classifyPeerReplacements WSL registrations', () => {
  it('keeps a rotated pairing for the same WSL distro registration', () => {
    const before = wslHost('wsl-host', 1, deployment('Ubuntu', DISTRO_ID))
    const after = wslHost(
      'wsl-host',
      2,
      deployment('ubuntu', DISTRO_ID, { localPort: 62000, remotePort: 7200 })
    )

    expect(rotated('wsl-host', before, after)).toEqual({
      retired: [],
      sameHost: [{ id: 'wsl-host', fromRevision: 1, toRevision: 2 }],
      pending: []
    })
  })

  it('tolerates one pre-identity registration but retires a proven distro-id change', () => {
    const before = wslHost('wsl-tolerant', 1, deployment('Ubuntu'))
    const after = wslHost('wsl-tolerant', 2, deployment('Ubuntu', DISTRO_ID))
    expect(rotated('wsl-tolerant', before, after).retired).toEqual([])

    const beforeIded = wslHost('wsl-identity', 1, deployment('Ubuntu', DISTRO_ID))
    const afterIded = wslHost('wsl-identity', 2, deployment('Ubuntu', OTHER_DISTRO_ID))
    expect(rotated('wsl-identity', beforeIded, afterIded).retired).toEqual(['wsl-identity'])
  })

  it('retires a rotated pairing when the WSL distro name changes', () => {
    const before = wslHost('wsl-renamed', 1, deployment('Ubuntu', DISTRO_ID))
    const after = wslHost('wsl-renamed', 2, deployment('Debian', DISTRO_ID))

    expect(rotated('wsl-renamed', before, after).retired).toEqual(['wsl-renamed'])
  })
})
