import { useCallback, useEffect, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store/index'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import {
  appendIntentLedgerEntry,
  parseIntentLedgerJson,
  serializeIntentLedgerJson,
  type IntentLedgerScopedEntry
} from '../../../../shared/intent-ledger/intent-ledger'

const REPO_INTENT_LEDGER_REL_PATH = '.mio/intent-ledger.json'

type IntentLedgerListResponse = {
  entries: IntentLedgerScopedEntry[]
  repoLedgerPath: string
}

type IntentLedgerExportResponse = IntentLedgerListResponse & {
  exportedCount: number
}

function repoLedgerFilePath(rootPath: string): string {
  return `${rootPath.replace(/[\\/]+$/, '')}/${REPO_INTENT_LEDGER_REL_PATH}`
}

async function readRemoteRepoIntentLedger(
  rootPath: string,
  connectionId: string
): Promise<IntentLedgerScopedEntry[]> {
  try {
    const file = await window.api.fs.readFile({
      filePath: repoLedgerFilePath(rootPath),
      connectionId
    })
    if (file.isBinary || !file.content.trim()) {
      return []
    }
    return parseIntentLedgerJson(file.content).map((entry) => ({ ...entry, origin: 'repo' }))
  } catch {
    return []
  }
}

export function useWorkbenchIntentLedger({
  rootPath,
  host,
  connectionId,
  activeWorktreeId
}: {
  rootPath: string | null
  host: ExecutionHostId
  connectionId?: string
  activeWorktreeId?: string
}) {
  const [entries, setEntries] = useState<IntentLedgerScopedEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!rootPath) {
      setEntries([])
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      if (connectionId) {
        setEntries(await readRemoteRepoIntentLedger(rootPath, connectionId))
        return
      }
      const target = ipcOrRuntimeTargetForHostId(host)
      if (!target) {
        setEntries([])
        return
      }
      const res = await callRuntimeRpc<IntentLedgerListResponse>(target, 'pipeline.intent.list', {
        workdir: rootPath
      })
      setEntries(res.entries)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [connectionId, host, rootPath])

  useEffect(() => {
    let active = true
    if (!rootPath) {
      setEntries([])
      setError(null)
      return
    }
    const run = async () => {
      try {
        if (connectionId) {
          const next = await readRemoteRepoIntentLedger(rootPath, connectionId)
          if (active) {
            setEntries(next)
          }
          return
        }
        const target = ipcOrRuntimeTargetForHostId(host)
        if (!target) {
          return
        }
        const res = await callRuntimeRpc<IntentLedgerListResponse>(target, 'pipeline.intent.list', {
          workdir: rootPath
        })
        if (active) {
          setEntries(res.entries)
        }
      } catch {
        // Keep badge count quiet on initial background load; explicit refresh surfaces errors.
      }
    }
    void run()
    return () => {
      active = false
    }
  }, [connectionId, host, rootPath])

  const addEntry = useCallback(
    async (input: { decision: string; why: string; paths: string[] }): Promise<boolean> => {
      if (!rootPath || saving) {
        return false
      }
      setSaving(true)
      setError(null)
      try {
        if (connectionId) {
          const existing = await readRemoteRepoIntentLedger(rootPath, connectionId)
          const next = appendIntentLedgerEntry(existing, {
            id: createNonSecureContextUuid(),
            createdAt: Date.now(),
            source: 'manual',
            decision: input.decision,
            why: input.why,
            paths: input.paths
          })
          await window.api.fs.writeFile({
            filePath: repoLedgerFilePath(rootPath),
            content: serializeIntentLedgerJson(next),
            connectionId
          })
          setEntries(next.map((entry) => ({ ...entry, origin: 'repo' })))
          return true
        }
        const target = ipcOrRuntimeTargetForHostId(host)
        if (!target) {
          return false
        }
        const res = await callRuntimeRpc<IntentLedgerListResponse>(target, 'pipeline.intent.add', {
          workdir: rootPath,
          decision: input.decision,
          why: input.why,
          paths: input.paths
        })
        setEntries(res.entries)
        return true
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
        return false
      } finally {
        setSaving(false)
      }
    },
    [connectionId, host, rootPath, saving]
  )

  const deleteEntry = useCallback(
    async (id: string) => {
      if (!rootPath || saving || connectionId) {
        return
      }
      const target = ipcOrRuntimeTargetForHostId(host)
      if (!target) {
        return
      }
      setSaving(true)
      setError(null)
      try {
        const res = await callRuntimeRpc<IntentLedgerListResponse>(
          target,
          'pipeline.intent.delete',
          { workdir: rootPath, id }
        )
        setEntries(res.entries)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setSaving(false)
      }
    },
    [connectionId, host, rootPath, saving]
  )

  const exportToRepoAndOpen = useCallback(async () => {
    if (!rootPath || saving) {
      return
    }
    setSaving(true)
    setError(null)
    try {
      let filePath = repoLedgerFilePath(rootPath)
      if (connectionId) {
        await window.api.fs.writeFile({
          filePath,
          content: serializeIntentLedgerJson(entries),
          connectionId
        })
      } else {
        const target = ipcOrRuntimeTargetForHostId(host)
        if (!target) {
          return
        }
        const res = await callRuntimeRpc<IntentLedgerExportResponse>(
          target,
          'pipeline.intent.export',
          { workdir: rootPath }
        )
        setEntries(res.entries)
        if (res.repoLedgerPath) {
          filePath = res.repoLedgerPath
        }
      }
      const state = useAppStore.getState()
      state.openFile({
        filePath,
        relativePath: REPO_INTENT_LEDGER_REL_PATH,
        worktreeId: activeWorktreeId ?? '',
        language: 'json',
        mode: 'edit'
      })
      state.setActiveView('terminal')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }, [activeWorktreeId, connectionId, entries, host, rootPath, saving])

  return {
    entries,
    loading,
    saving,
    error,
    refresh,
    addEntry,
    deleteEntry,
    exportToRepoAndOpen
  }
}
