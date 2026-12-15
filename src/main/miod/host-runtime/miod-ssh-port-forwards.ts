import type { SshConnectionState } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { SshConnection } from '../../ssh/connection/ssh-connection'
import type { SshConnectionManager } from '../../ssh/connection/ssh-connection-manager'
import {
  addForwardOnFreeLocalPort,
  assertLoopbackPortFree
} from '../../ssh/port-forwarding/forward-local-port-choice'
import {
  forwardKey,
  nextSavedPortForwards,
  type ForwardMapping
} from '../../ssh/port-forwarding/saved-port-forward-list'
import {
  PortForwardTornDownError,
  SshPortForwardManager
} from '../../ssh/port-forwarding/ssh-port-forward'
import { setSshPortForwardHandlers } from '../../ssh/port-forwarding/ssh-port-forward-registry'
import { listSshDetectedPorts } from '../../ssh/port-forwarding/ssh-detected-ports'
import { Ssh2PortForwardProvider } from '../../ssh/port-forwarding/ssh2-port-forward-provider'
import { SystemSshPortForwardProvider } from '../../ssh/port-forwarding/system-ssh-port-forward-provider'
import type { SshConnectionStore } from '../../ssh/targets/ssh-connection-store'
import { createSshPortForwardFailureTracker } from './miod-ssh-port-forward-backoff'

export type MiodSshPortForwardLifecycle = {
  handleStateChange: (targetId: string, state: SshConnectionState) => void
  removeTarget: (targetId: string) => Promise<void>
  cleanup: () => Promise<void>
}

export function installMiodSshPortForwards(args: {
  runtime: MioRuntimeService
  sshStore: SshConnectionStore
  manager: SshConnectionManager
  shouldPublish: (targetId: string) => boolean
}): MiodSshPortForwardLifecycle {
  const { runtime, sshStore, manager, shouldPublish } = args
  const queues = new Map<string, Promise<unknown>>()
  const restoredOn = new Map<string, { conn: SshConnection; generation: number }>()

  const serialize = <T>(targetId: string, op: () => Promise<T>): Promise<T> => {
    const previous = queues.get(targetId) ?? Promise.resolve()
    const result = previous.then(op)
    const settled = result.then(
      () => {},
      () => {}
    )
    queues.set(targetId, settled)
    void settled.finally(() => {
      if (queues.get(targetId) === settled) {
        queues.delete(targetId)
      }
    })
    return result
  }

  const pfManager = new SshPortForwardManager<SshConnection>(
    {
      onForwardClosed: (entry, reason) => {
        if (reason.kind !== 'unexpected-exit') {
          return
        }
        tracker.recordFailure(
          entry.connectionId,
          entry,
          new Error(reason.detail ?? 'Port forward closed unexpectedly'),
          'exit'
        )
        publish(entry.connectionId)
      }
    },
    [new Ssh2PortForwardProvider(), new SystemSshPortForwardProvider()]
  )

  const tracker = createSshPortForwardFailureTracker({
    listLiveForwards: (targetId) => pfManager.listForwards(targetId),
    getSavedForwards: (targetId) => sshStore.getTarget(targetId)?.portForwards ?? []
  })

  const publish = (targetId: string): void => {
    if (!shouldPublish(targetId)) {
      return
    }
    runtime.notifySshPortForwardsChanged(
      targetId,
      pfManager.listForwards(targetId),
      tracker.listUnrestored(targetId)
    )
  }

  const persist = (targetId: string, dropped?: ForwardMapping): void => {
    const existing = sshStore.getTarget(targetId)?.portForwards ?? []
    const saved = nextSavedPortForwards(
      pfManager.listForwards(targetId),
      existing,
      dropped ? [dropped] : []
    )
    sshStore.updateTarget(targetId, { portForwards: saved.length > 0 ? saved : undefined })
  }

  const requireConnected = (targetId: string): SshConnection => {
    const conn = manager.getConnection(targetId)
    if (!conn || conn.isDisposed()) {
      throw new Error('SSH connection is not established')
    }
    return conn
  }

  const restoreForTarget = async (targetId: string): Promise<void> => {
    const target = sshStore.getTarget(targetId)
    if (!target?.portForwards?.length) {
      return
    }
    const conn = manager.getConnection(targetId)
    if (!conn || conn.isDisposed()) {
      return
    }
    const generation = conn.getConnectGeneration()
    const previous = restoredOn.get(targetId)
    if (previous && (previous.conn !== conn || previous.generation !== generation)) {
      tracker.forgetTarget(targetId)
    }
    await pfManager.closeStaleForwards(targetId, conn)
    const live = new Set(pfManager.listForwards(targetId).map(forwardKey))
    for (const saved of target.portForwards) {
      if (live.has(forwardKey(saved)) || tracker.isBackingOff(targetId, saved)) {
        continue
      }
      if (manager.getConnection(targetId) !== conn) {
        return
      }
      try {
        const entry = await pfManager.addForward(
          targetId,
          conn,
          saved.localPort,
          saved.remoteHost,
          saved.remotePort,
          saved.label
        )
        if (manager.getConnection(targetId) !== conn) {
          await pfManager.removeForwardAndWait(entry.id)
          return
        }
        tracker.recordStarted(targetId, saved)
      } catch (err) {
        if (
          err instanceof PortForwardTornDownError ||
          conn.isDisposed() ||
          manager.getConnection(targetId) !== conn
        ) {
          return
        }
        tracker.recordFailure(targetId, saved, err, 'start')
      }
    }
    if (manager.getConnection(targetId) === conn) {
      restoredOn.set(targetId, { conn, generation })
    }
    persist(targetId)
    publish(targetId)
  }

  setSshPortForwardHandlers({
    addPortForward: ({ targetId, localPort, remoteHost, remotePort, label }) =>
      serialize(targetId, async () => {
        const conn = requireConnected(targetId)
        if (localPort > 0) {
          await assertLoopbackPortFree(localPort)
        }
        const entry = await pfManager.addForward(
          targetId,
          conn,
          localPort,
          remoteHost,
          remotePort,
          label
        )
        tracker.clearEntry(targetId, entry)
        persist(targetId)
        publish(targetId)
        return entry
      }),
    ensurePortForward: ({ targetId, remotePort }) =>
      serialize(targetId, async () => {
        const conn = requireConnected(targetId)
        const existing = pfManager
          .listForwards(targetId)
          .find(
            (forward) =>
              forward.remotePort === remotePort &&
              (forward.remoteHost === '127.0.0.1' || forward.remoteHost === 'localhost') &&
              pfManager.isForwardServing(forward.id, conn)
          )
        if (existing) {
          return { entry: existing, created: false }
        }
        const saved = sshStore.getTarget(targetId)?.portForwards ?? []
        const preferred = saved.find((f) => f.remotePort === remotePort)?.localPort
        const reserved = new Set<number>([
          ...saved.map((f) => f.localPort).filter((port) => port !== preferred),
          ...pfManager.heldLocalPorts()
        ])
        const entry = await addForwardOnFreeLocalPort({
          remotePort,
          preferredLocalPort: preferred,
          holdsIpv6Loopback: false,
          reservedLocalPorts: reserved,
          add: (localPort) =>
            pfManager.addForward(targetId, conn, localPort, 'localhost', remotePort),
          remove: (id) => pfManager.removeForwardAndWait(id)
        })
        persist(targetId)
        publish(targetId)
        return { entry, created: true }
      }),
    updatePortForward: ({ id, targetId, localPort, remoteHost, remotePort, label }) =>
      serialize(targetId, async () => {
        const conn = requireConnected(targetId)
        const existing = pfManager.listForwards(targetId).find((f) => f.id === id)
        if (!existing) {
          throw new Error(`Port forward "${id}" not found`)
        }
        if (localPort > 0 && localPort !== existing.localPort) {
          await assertLoopbackPortFree(localPort)
        }
        const entry = await pfManager.updateForward(
          id,
          conn,
          localPort,
          remoteHost,
          remotePort,
          label
        )
        persist(targetId, existing)
        publish(targetId)
        return entry
      }),
    removePortForward: async ({ id }) => {
      const targetEntry = pfManager.listForwards().find((f) => f.id === id)
      if (!targetEntry) {
        return null
      }
      return serialize(targetEntry.connectionId, async () => {
        const removed = await pfManager.removeForwardAndWait(id)
        if (!removed) {
          return null
        }
        tracker.clearEntry(targetEntry.connectionId, removed)
        persist(targetEntry.connectionId, removed)
        publish(targetEntry.connectionId)
        return removed
      })
    },
    listPortForwards: async (query) => pfManager.listForwards(query?.targetId),
    listUnrestoredPortForwards: async ({ targetId }) => tracker.listUnrestored(targetId),
    removeSavedPortForward: ({ targetId, localPort, remoteHost, remotePort }) =>
      serialize(targetId, async () => {
        const dropped: ForwardMapping = { localPort, remoteHost, remotePort }
        const existing = sshStore.getTarget(targetId)?.portForwards ?? []
        const saved = existing.filter((f) => forwardKey(f) !== forwardKey(dropped))
        sshStore.updateTarget(targetId, { portForwards: saved.length > 0 ? saved : undefined })
        tracker.clearEntry(targetId, dropped)
        publish(targetId)
      }),
    listDetectedPorts: ({ targetId }) => listSshDetectedPorts(requireConnected(targetId))
  })

  return {
    handleStateChange: (targetId, state) => {
      if (state.status === 'connected') {
        void serialize(targetId, () => restoreForTarget(targetId)).catch(() => {})
      } else if (state.status === 'disconnected' || state.status === 'error') {
        void serialize(targetId, async () => {
          await pfManager.removeAllForwards(targetId)
          publish(targetId)
        }).catch(() => {})
      }
    },
    removeTarget: (targetId) =>
      serialize(targetId, async () => {
        tracker.forgetTarget(targetId)
        restoredOn.delete(targetId)
        await pfManager.removeAllForwards(targetId)
      }),
    cleanup: async () => {
      setSshPortForwardHandlers(null)
      const targetIds = new Set(pfManager.listForwards().map((entry) => entry.connectionId))
      await Promise.all([...targetIds].map((targetId) => pfManager.removeAllForwards(targetId)))
      tracker.clearAll()
      restoredOn.clear()
    }
  }
}
