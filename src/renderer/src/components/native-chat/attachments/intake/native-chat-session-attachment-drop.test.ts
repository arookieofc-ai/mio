import { describe, expect, it, vi } from 'vitest'
import type { RuntimeHostConnectionState } from '../../../../../../shared/remote-runtime/host-status/runtime-host-connection-state'
import type { NativeChatRuntimeSessionAttachmentOwner } from '../uploads/native-chat-attachment-owner'

const host = vi.hoisted(
  (): {
    state: RuntimeHostConnectionState
    regained: Map<string, Set<() => void>>
    connectDuringSubscribe: boolean
  } => ({
    state: 'connected',
    regained: new Map(),
    connectDuringSubscribe: false
  })
)

vi.mock('@/runtime/hosts/connections/runtime-host-contact-regained', () => ({
  subscribeRuntimeHostContactRegained: (environmentId: string, listener: () => void) => {
    const listeners = host.regained.get(environmentId) ?? new Set()
    host.regained.set(environmentId, listeners)
    listeners.add(listener)
    if (host.connectDuringSubscribe) {
      host.state = 'connected'
    }
    return () => listeners.delete(listener)
  }
}))

vi.mock('@/runtime/hosts/connections/runtime-host-connection-state', () => ({
  runtimeHostConnectionStateForEntry: () => host.state
}))

vi.mock('@/store/slices/runtime-status/views/runtime-status-owner', () => ({
  readRuntimeStatuses: () => new Map()
}))

vi.mock('../uploads/native-chat-session-attachment-upload', () => ({
  prepareNativeChatSessionAttachmentUpload: vi.fn(async () => ({
    ok: true,
    target: { environmentId: 'env-1', sessionId: 'session-1' }
  })),
  uploadNativeChatSessionAttachmentPaths: vi.fn()
}))

import { uploadNativeChatSessionAttachmentPaths } from '../uploads/native-chat-session-attachment-upload'
import { attachNativeChatSessionAttachmentPaths } from './native-chat-session-attachment-drop'

const owner: NativeChatRuntimeSessionAttachmentOwner = {
  kind: 'runtime-session',
  environmentId: 'env-1',
  sessionId: 'session-1',
  pairingRevision: 1
}

function chips() {
  const dropped = new Set<string>()
  const resolved: [string, string][] = []
  return {
    dropped,
    resolved,
    api: {
      begin: () => null,
      resolve: (id: string, path: string) => {
        if (dropped.has(id)) {
          return false
        }
        resolved.push([id, path])
        return true
      },
      drop: (id: string) => {
        if (dropped.has(id)) {
          return false
        }
        dropped.add(id)
        return true
      },
      attachReferences: () => true
    }
  }
}

function args(chipState: ReturnType<typeof chips>) {
  return {
    pending: [{ path: '/tmp/dropped.png', chipId: 'chip-1' }],
    owner,
    chips: chipState.api,
    isAbandoned: () => false,
    ownerStillCurrent: () => true,
    setNotice: vi.fn()
  }
}

describe('attachNativeChatSessionAttachmentPaths host-outage retry', () => {
  it('keeps chips pending after a failure while the host is down and retries once contact returns', async () => {
    host.regained.clear()
    const uploads = vi.mocked(uploadNativeChatSessionAttachmentPaths)
    uploads.mockReset()
    const chipState = chips()
    // The link dropped mid-upload; the host answers nothing and reads as reconnecting.
    host.state = 'reconnecting'
    uploads.mockRejectedValueOnce(new Error('Runtime environment disconnected'))
    const first = args(chipState)
    await attachNativeChatSessionAttachmentPaths(first)
    expect(chipState.dropped.size).toBe(0)
    expect(chipState.resolved).toEqual([])
    expect(first.setNotice).not.toHaveBeenCalled()
    expect(host.regained.get('env-1')?.size).toBe(1)

    // Recovery: the upload answers, so no watch remains and the chip resolves.
    host.state = 'connected'
    uploads.mockResolvedValueOnce({
      uploaded: [{ sourcePath: '/tmp/dropped.png', path: '/host/attachments/d.png' }],
      skipped: [],
      failed: []
    })
    host.regained.get('env-1')?.forEach((listener) => listener())
    await vi.waitFor(() =>
      expect(chipState.resolved).toEqual([['chip-1', '/host/attachments/d.png']])
    )
    expect(chipState.dropped.size).toBe(0)
    expect(host.regained.get('env-1')?.size ?? 0).toBe(0)
    expect(uploads).toHaveBeenCalledTimes(2)
  })

  it('retries only unanswered files when part of the batch already uploaded', async () => {
    host.regained.clear()
    host.state = 'reconnecting'
    const uploads = vi.mocked(uploadNativeChatSessionAttachmentPaths)
    uploads.mockReset().mockResolvedValueOnce({
      uploaded: [{ sourcePath: '/tmp/good.png', path: '/host/attachments/good.png' }],
      skipped: [],
      failed: [{ sourcePath: '/tmp/dropped.png', reason: 'Runtime environment disconnected' }]
    })
    const chipState = chips()
    const input = args(chipState)
    input.pending = [
      { path: '/tmp/good.png', chipId: 'chip-good' },
      { path: '/tmp/dropped.png', chipId: 'chip-dropped' }
    ]
    await attachNativeChatSessionAttachmentPaths(input)
    expect(chipState.resolved).toEqual([['chip-good', '/host/attachments/good.png']])
    expect(chipState.dropped.size).toBe(0)
    expect(input.setNotice).not.toHaveBeenCalled()
    expect(host.regained.get('env-1')?.size).toBe(1)

    uploads.mockResolvedValueOnce({
      uploaded: [{ sourcePath: '/tmp/dropped.png', path: '/host/attachments/dropped.png' }],
      skipped: [],
      failed: []
    })
    host.state = 'connected'
    host.regained.get('env-1')?.forEach((listener) => listener())
    await vi.waitFor(() =>
      expect(chipState.resolved).toEqual([
        ['chip-good', '/host/attachments/good.png'],
        ['chip-dropped', '/host/attachments/dropped.png']
      ])
    )
    expect(uploads.mock.calls[1]?.[0]).toEqual(['/tmp/dropped.png'])
    expect(host.regained.get('env-1')?.size ?? 0).toBe(0)
  })

  it('retries when contact returns while the reconnect watch is being installed', async () => {
    host.regained.clear()
    host.state = 'reconnecting'
    host.connectDuringSubscribe = true
    const uploads = vi.mocked(uploadNativeChatSessionAttachmentPaths)
    uploads
      .mockReset()
      .mockRejectedValueOnce(new Error('Runtime environment disconnected'))
      .mockResolvedValueOnce({
        uploaded: [{ sourcePath: '/tmp/dropped.png', path: '/host/attachments/dropped.png' }],
        skipped: [],
        failed: []
      })
    const chipState = chips()
    const input = args(chipState)
    await attachNativeChatSessionAttachmentPaths(input)
    await vi.waitFor(() =>
      expect(chipState.resolved).toEqual([['chip-1', '/host/attachments/dropped.png']])
    )
    host.connectDuringSubscribe = false
    expect(chipState.dropped.size).toBe(0)
    expect(host.regained.get('env-1')?.size ?? 0).toBe(0)
    expect(uploads).toHaveBeenCalledTimes(2)
  })

  it('drops chips with a notice when the host answers with per-file failures', async () => {
    host.regained.clear()
    host.state = 'connected'
    const uploads = vi.mocked(uploadNativeChatSessionAttachmentPaths)
    uploads.mockReset().mockResolvedValue({
      uploaded: [],
      skipped: [],
      failed: [{ sourcePath: '/tmp/dropped.png', reason: 'too large' }]
    })
    const chipState = chips()
    const input = args(chipState)
    await attachNativeChatSessionAttachmentPaths(input)
    expect(chipState.dropped.has('chip-1')).toBe(true)
    expect(input.setNotice).toHaveBeenCalled()
    expect(host.regained.get('env-1')?.size ?? 0).toBe(0)
  })

  it('drops chips with a notice when the host itself skipped the files', async () => {
    host.regained.clear()
    host.state = 'reconnecting'
    const uploads = vi.mocked(uploadNativeChatSessionAttachmentPaths)
    uploads.mockReset().mockResolvedValue({
      uploaded: [],
      skipped: [{ sourcePath: '/tmp/dropped.png', reason: 'unsupported' }],
      failed: []
    })
    const chipState = chips()
    const input = args(chipState)
    await attachNativeChatSessionAttachmentPaths(input)
    expect(chipState.dropped.has('chip-1')).toBe(true)
    expect(host.regained.get('env-1')?.size ?? 0).toBe(0)
  })
})
