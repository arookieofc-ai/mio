import { useCallback, useEffect, useRef } from 'react'
import { MIO_SIDEBAR_INPUTS_IS_MAIN } from '../../../../src/shared/sidebar-list/feed/sidebar-inputs-switch'
import { savePinnedIds } from '../../storage/preferences'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import {
  getWorktreeRowIdentity,
  isSameWorktreeRow
} from '../../worktree/row-presentation/worktree-host-row-identity'
import { isWorktreePinned } from '../../worktree/workspace-list/workspace-list-sections'
import type { Worktree } from '../../worktree/workspace-list/workspace-list-types'
import { worktreePinWrite } from '../host-screen-operations'
import type { HostScreenState } from '../use-host-screen-state'

export function useHostWorktreePinActions(args: {
  client: RpcClient | null
  clientForRow: (item: Pick<Worktree, 'hostId'>) => RpcClient | null
  hostId: string | undefined
  state: HostScreenState
}) {
  const { client, clientForRow, hostId, state } = args
  const {
    pinnedIds,
    setActionFailure,
    setLastKnownWorktrees,
    setPinnedIds,
    setServerWorkspaces,
    setWorktrees,
    worktrees
  } = state
  const pinWriteSequence = useRef(new Map<string, number>())
  const pinnedIdsRef = useRef(pinnedIds)
  const pinPersistenceRef = useRef<Promise<void>>(Promise.resolve())

  useEffect(() => {
    pinnedIdsRef.current = pinnedIds
  }, [pinnedIds])

  const persistPins = useCallback(
    (ids: Set<string>): Promise<void> => {
      if (!hostId) {
        return Promise.resolve()
      }
      const write = pinPersistenceRef.current.then(() => savePinnedIds(hostId, ids))
      pinPersistenceRef.current = write.catch(() => {})
      return write
    },
    [hostId]
  )

  const updateLocalPins = useCallback(
    (worktreeId: string, pinned: boolean): Promise<void> => {
      if (MIO_SIDEBAR_INPUTS_IS_MAIN) {
        return Promise.resolve()
      }
      const next = new Set(pinnedIdsRef.current)
      if (pinned) {
        next.add(worktreeId)
      } else {
        next.delete(worktreeId)
      }
      pinnedIdsRef.current = next
      setPinnedIds(next)
      return persistPins(next)
    },
    [persistPins, setPinnedIds]
  )

  const togglePin = useCallback(
    (item: Worktree) => {
      const identity = getWorktreeRowIdentity(item)
      const sequence = (pinWriteSequence.current.get(identity) ?? 0) + 1
      pinWriteSequence.current.set(identity, sequence)
      const isLatest = () => pinWriteSequence.current.get(identity) === sequence
      if (item.hostId?.startsWith('runtime:')) {
        const rowClient = clientForRow(item)
        if (!rowClient) {
          setActionFailure('Could not reach the workspace host. Try again.', () => togglePin(item))
          return
        }
        const isPinned = !item.isPinned
        setServerWorkspaces((prev) => ({
          ...prev,
          worktrees: prev.worktrees.map((w) =>
            isSameWorktreeRow(w, item) ? { ...w, isPinned } : w
          )
        }))
        void worktreePinWrite
          .request(rowClient, { worktree: `id:${item.worktreeId}`, isPinned })
          .then((reply) => {
            if (!worktreePinWrite.interpret(reply).accepted) {
              throw new Error('pin refused')
            }
          })
          .catch(() => {
            if (!isLatest()) {
              return
            }
            setServerWorkspaces((prev) => ({
              ...prev,
              worktrees: prev.worktrees.map((w) =>
                isSameWorktreeRow(w, item) ? { ...w, isPinned: item.isPinned === true } : w
              )
            }))
            setActionFailure(
              isPinned
                ? 'Could not pin workspace. Try again.'
                : 'Could not unpin workspace. Try again.',
              () => togglePin(item)
            )
          })
        return
      }

      const { worktreeId } = item
      const worktree = worktrees.find((w) => w.worktreeId === worktreeId)
      const currentlyPinned = worktree
        ? isWorktreePinned(worktree, pinnedIds)
        : pinnedIds.has(worktreeId)
      const newPinned = !currentlyPinned
      setWorktrees((prev) =>
        prev.map((w) => (w.worktreeId === worktreeId ? { ...w, isPinned: newPinned } : w))
      )
      setLastKnownWorktrees((prev) =>
        prev.map((w) => (w.worktreeId === worktreeId ? { ...w, isPinned: newPinned } : w))
      )

      const localWrite = updateLocalPins(worktreeId, newPinned)
      const remoteWrite = client
        ? worktreePinWrite
            .request(client, { worktree: `id:${worktreeId}`, isPinned: newPinned })
            .then((reply) => {
              if (!worktreePinWrite.interpret(reply).accepted) {
                throw new Error('pin refused')
              }
            })
        : Promise.resolve()
      void Promise.all([localWrite, remoteWrite]).catch(() => {
        if (!isLatest()) {
          return
        }
        setWorktrees((prev) =>
          prev.map((w) =>
            w.worktreeId === worktreeId && w.isPinned === newPinned
              ? { ...w, isPinned: currentlyPinned }
              : w
          )
        )
        setLastKnownWorktrees((prev) =>
          prev.map((w) =>
            w.worktreeId === worktreeId && w.isPinned === newPinned
              ? { ...w, isPinned: currentlyPinned }
              : w
          )
        )
        if (!MIO_SIDEBAR_INPUTS_IS_MAIN) {
          const currentPins = pinnedIdsRef.current
          if (currentPins.has(worktreeId) === newPinned) {
            const restored = new Set(currentPins)
            if (currentlyPinned) {
              restored.add(worktreeId)
            } else {
              restored.delete(worktreeId)
            }
            pinnedIdsRef.current = restored
            setPinnedIds(restored)
            void persistPins(restored).catch(() => {})
          }
        }
        setActionFailure(
          newPinned
            ? 'Could not pin workspace. Try again.'
            : 'Could not unpin workspace. Try again.',
          () => togglePin(item)
        )
      })
    },
    [
      client,
      clientForRow,
      hostId,
      pinnedIds,
      persistPins,
      setActionFailure,
      setLastKnownWorktrees,
      setPinnedIds,
      setServerWorkspaces,
      setWorktrees,
      updateLocalPins,
      worktrees
    ]
  )

  return { togglePin }
}

export type HostWorktreePinActions = ReturnType<typeof useHostWorktreePinActions>
