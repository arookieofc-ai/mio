// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { publicRuntimeEnvironment } from '../rpc/testing/paired-runtime-environment-test-fixture'
import type { AgentLaunchSettingsOwner } from './agent-launch-settings-transport'
import { useHostAgentPermissionSettings } from './use-host-agent-permission-settings'

const reads: { signal: AbortSignal; resolve: (value: unknown) => void }[] = []
type SettingsListener = (owner: AgentLaunchSettingsOwner) => void
const changeListeners = new Set<SettingsListener>()
vi.mock('./agent-launch-settings-transport', () => ({
  readHostAgentLaunchSettings: (_owner: unknown, signal: AbortSignal) =>
    new Promise((resolve) => reads.push({ signal, resolve })),
  subscribeHostAgentLaunchSettings: (listener: SettingsListener) => {
    changeListeners.add(listener)
    return () => changeListeners.delete(listener)
  }
}))

const answer = (mode: string) => ({ agentPermission: { default: mode, overrides: {} } })

// Two views of one host share one answer; a newer read wins and cancels the older one; the last view closing cancels.
it('keeps one latest-wins answer per host and cancels reads no view needs', async () => {
  useAppStore.setState({
    runtimeEnvironments: [publicRuntimeEnvironment({ id: 'env1', createdAt: 5 })]
  })
  const first = renderHook(() => useHostAgentPermissionSettings('env1'))
  const second = renderHook(() => useHostAgentPermissionSettings('env1'))
  expect(reads).toHaveLength(1)
  act(() =>
    changeListeners.forEach((listener) => listener({ environmentId: 'env1', pairingRevision: 5 }))
  )
  expect(reads).toHaveLength(2)
  expect(reads[0].signal.aborted).toBe(true)
  await act(async () => reads[1].resolve(answer('ask')))
  await act(async () => reads[0].resolve(answer('full-access')))
  expect(first.result.current?.agentPermissionDefault).toBe('ask')
  expect(second.result.current?.agentPermissionDefault).toBe('ask')
  act(() =>
    changeListeners.forEach((listener) => listener({ environmentId: 'env1', pairingRevision: 5 }))
  )
  first.unmount()
  second.unmount()
  expect(reads[2].signal.aborted).toBe(true)
  const reopened = renderHook(() => useHostAgentPermissionSettings('env1'))
  expect(reopened.result.current).toBeNull()
  reopened.unmount()
})
