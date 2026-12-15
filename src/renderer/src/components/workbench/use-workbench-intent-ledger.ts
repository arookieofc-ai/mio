import { useCallback, useEffect, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store/index'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { ensureWorkbenchDirs } from './workflow-yaml-io'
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

type AsyncResult<T> = { ok: true; value: T } | { ok: false; error: string }

function repoLedgerFilePath(rootPath: string): string {
  return `${rootPath.replace(/[\\/]+$/, '')}/${REPO_INTENT_LEDGER_REL_PATH}`
}

async function settleAsync<T>(work: () => Promise<T>): Promise<AsyncResult<T>> {
  try {
    return { ok: true, value: await work() }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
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

async function fetchIntentLedgerEntries(
  rootPath: string,
  host: ExecutionHostId,
  connectionId?: string
): Promise<IntentLedgerScopedEntry[]> {
  if (connectionId) {
    return readRemoteRepoIntentLedger(rootPath, connectionId)
  }
  const target = ipcOrRuntimeTargetForHostId(host)
  if (!target) {
    return []
  }
  const res = await callRuntimeRpc<IntentLedgerListResponse>(target, 'pipeline.intent.list', {
    workdir: rootPath
  })
  return res.entries
}

async function persistIntentLedgerEntry(
  rootPath: string,
  host: ExecutionHostId,
  input: { decision: string; why: string; paths: string[] },
  connectionId?: string
): Promise<IntentLedgerScopedEntry[] | null> {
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
    await ensureWorkbenchDirs(rootPath, ['.mio'], connectionId)
    await window.api.fs.writeFile({
      filePath: repoLedgerFilePath(rootPath),
      content: serializeIntentLedgerJson(next),
      connectionId
    })
    return next.map((entry) => ({ ...entry, origin: 'repo' }))
  }
  const target = ipcOrRuntimeTargetForHostId(host)
  if (!target) {
    return null
  }
  const res = await callRuntimeRpc<IntentLedgerListResponse>(target, 'pipeline.intent.add', {
    workdir: rootPath,
    decision: input.decision,
    why: input.why,
    paths: input.paths
  })
  return res.entries
}

async function removeLocalIntentLedgerEntry(
  rootPath: string,
  host: ExecutionHostId,
  id: string
): Promise<IntentLedgerScopedEntry[] | null> {
  const target = ipcOrRuntimeTargetForHostId(host)
  if (!target) {
    return null
  }
  const res = await callRuntimeRpc<IntentLedgerListResponse>(target, 'pipeline.intent.delete', {
    workdir: rootPath,
    id
  })
  return res.entries
}

async function exportIntentLedgerFile(
  rootPath: string,
  host: ExecutionHostId,
  entries: readonly IntentLedgerScopedEntry[],
  connectionId?: string
): Promise<{ filePath: string; entries?: IntentLedgerScopedEntry[] } | null> {
  const defaultPath = repoLedgerFilePath(rootPath)
  if (connectionId) {
    await ensureWorkbenchDirs(rootPath, ['.mio'], connectionId)
    await window.api.fs.writeFile({
      filePath: defaultPath,
      content: serializeIntentLedgerJson(entries),
      connectionId
    })
    return { filePath: defaultPath }
  }
  const target = ipcOrRuntimeTargetForHostId(host)
  if (!target) {
    return null
  }
  const res = await callRuntimeRpc<IntentLedgerExportResponse>(target, 'pipeline.intent.export', {
    workdir: rootPath
  })
  return {
    filePath: res.repoLedgerPath || defaultPath,
    entries: res.entries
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
    const result = await settleAsync(() => fetchIntentLedgerEntries(rootPath, host, connectionId))
    if (result.ok) {
      setEntries(result.value)
    } else {
      setError(result.error)
    }
    setLoading(false)
  }, [connectionId, host, rootPath])

  useEffect(() => {
    let active = true
    if (!rootPath) {
      setEntries([])
      setError(null)
      return
    }
    void settleAsync(() => fetchIntentLedgerEntries(rootPath, host, connectionId)).then(
      (result) => {
        if (active && result.ok) {
          setEntries(result.value)
        }
      }
    )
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
      const result = await settleAsync(() =>
        persistIntentLedgerEntry(rootPath, host, input, connectionId)
      )
      setSaving(false)
      if (!result.ok) {
        setError(result.error)
        return false
      }
      if (!result.value) {
        return false
      }
      setEntries(result.value)
      return true
    },
    [connectionId, host, rootPath, saving]
  )

  const deleteEntry = useCallback(
    async (id: string) => {
      if (!rootPath || saving || connectionId) {
        return
      }
      setSaving(true)
      setError(null)
      const result = await settleAsync(() => removeLocalIntentLedgerEntry(rootPath, host, id))
      setSaving(false)
      if (!result.ok) {
        setError(result.error)
        return
      }
      if (result.value) {
        setEntries(result.value)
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
    const result = await settleAsync(() =>
      exportIntentLedgerFile(rootPath, host, entries, connectionId)
    )
    setSaving(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (!result.value) {
      return
    }
    if (result.value.entries) {
      setEntries(result.value.entries)
    }
    const state = useAppStore.getState()
    state.openFile({
      filePath: result.value.filePath,
      relativePath: REPO_INTENT_LEDGER_REL_PATH,
      worktreeId: activeWorktreeId ?? '',
      language: 'json',
      mode: 'edit'
    })
    state.setActiveView('terminal')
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
