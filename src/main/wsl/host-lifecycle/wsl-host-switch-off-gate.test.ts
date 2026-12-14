import { expect, it } from 'vitest'
import type { WslHostDeploymentRecord } from '../../../shared/remote-runtime/host-store/wsl-host-deployment-store'
import {
  forgetWslHostSwitchOffStateRead,
  takeWslHostSwitchOffStateRead,
  wslHostFocusRefused
} from './wsl-host-switch-off-gate'

const host: WslHostDeploymentRecord = {
  kind: 'wsl',
  distro: 'Ubuntu',
  localPort: 1,
  remotePort: 2,
  environmentId: 'wsl:ubuntu',
  createdAt: 1
}

it('allows automatic reconnection only for the distro that became ready this session with WSL hosts off', () => {
  const ready = new Map([['debian', 1]])
  const gate = { deps: { isEnabled: () => false }, ready }
  expect(wslHostFocusRefused(gate, host)).toBe(true)
  ready.set('ubuntu', 1)
  expect(wslHostFocusRefused(gate, host)).toBe(false)
})

it('allows a fresh distro state read after a host is removed and added again', () => {
  const id = host.environmentId
  try {
    expect(takeWslHostSwitchOffStateRead(id)).toBe(true)
    expect(takeWslHostSwitchOffStateRead(id)).toBe(false)
    forgetWslHostSwitchOffStateRead(id)
    expect(takeWslHostSwitchOffStateRead(id)).toBe(true)
  } finally {
    forgetWslHostSwitchOffStateRead(id)
  }
})
