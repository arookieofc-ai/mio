import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { captureIntentLedgerDecision } from '../observability/trace-capture'
import {
  appendIntentLedgerEntry,
  mergeIntentLedgers,
  mergeScopedIntentLedgers,
  parseIntentLedgerJson,
  removeIntentLedgerEntry,
  serializeIntentLedgerJson,
  type IntentLedgerEntry,
  type IntentLedgerScopedEntry
} from '../../shared/intent-ledger/intent-ledger'

export const REPO_INTENT_LEDGER_REL_PATH = '.mio/intent-ledger.json'

export type WorkspaceIntentLedgerSnapshot = {
  entries: IntentLedgerScopedEntry[]
  repoLedgerPath: string
}

function repoLedgerPath(cwd: string): string {
  return path.join(cwd, '.mio', 'intent-ledger.json')
}

function localLedgerPath(cwd: string, userDataPath?: string): string {
  const baseDir = userDataPath ?? getAppEnvironment().getPath('userData')
  const normalized = path.resolve(cwd).replace(/\\/g, '/').toLowerCase()
  const key = createHash('sha256').update(normalized).digest('hex').slice(0, 16)
  return path.join(baseDir, 'intent-ledgers', `${key}.json`)
}

async function readLedgerFile(filePath: string): Promise<IntentLedgerEntry[]> {
  try {
    const content = await readFile(filePath, 'utf8')
    return parseIntentLedgerJson(content)
  } catch {
    return []
  }
}

export async function listWorkspaceIntentLedger(
  cwd: string,
  options?: { userDataPath?: string }
): Promise<WorkspaceIntentLedgerSnapshot> {
  if (!cwd.trim()) {
    return { entries: [], repoLedgerPath: '' }
  }
  const targetRepoPath = repoLedgerPath(cwd)
  const [repoEntries, localEntries] = await Promise.all([
    readLedgerFile(targetRepoPath),
    readLedgerFile(localLedgerPath(cwd, options?.userDataPath))
  ])
  return {
    entries: mergeScopedIntentLedgers(repoEntries, localEntries),
    repoLedgerPath: targetRepoPath
  }
}

export async function readWorkspaceIntentLedger(
  cwd: string,
  options?: { userDataPath?: string }
): Promise<IntentLedgerEntry[]> {
  if (!cwd.trim()) {
    return []
  }
  const [repoEntries, localEntries] = await Promise.all([
    readLedgerFile(repoLedgerPath(cwd)),
    readLedgerFile(localLedgerPath(cwd, options?.userDataPath))
  ])
  return mergeIntentLedgers(repoEntries, localEntries)
}

export async function recordWorkspaceIntentEntry(
  cwd: string,
  entry: Omit<IntentLedgerEntry, 'id' | 'createdAt'> & { id?: string; createdAt?: number },
  options?: { userDataPath?: string }
): Promise<IntentLedgerEntry | null> {
  if (!cwd.trim()) {
    return null
  }
  const filePath = localLedgerPath(cwd, options?.userDataPath)
  const existing = await readLedgerFile(filePath)
  const created: IntentLedgerEntry = {
    ...entry,
    id: entry.id ?? randomUUID(),
    createdAt: entry.createdAt ?? Date.now()
  }
  const next = appendIntentLedgerEntry(existing, created)
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, serializeIntentLedgerJson(next), 'utf8')
  captureIntentLedgerDecision(created, cwd)
  return created
}

export async function deleteWorkspaceIntentEntry(
  cwd: string,
  id: string,
  options?: { userDataPath?: string }
): Promise<WorkspaceIntentLedgerSnapshot> {
  if (!cwd.trim()) {
    return { entries: [], repoLedgerPath: '' }
  }
  const filePath = localLedgerPath(cwd, options?.userDataPath)
  const existing = await readLedgerFile(filePath)
  const next = removeIntentLedgerEntry(existing, id)
  if (next.length !== existing.length) {
    await mkdir(path.dirname(filePath), { recursive: true })
    await writeFile(filePath, serializeIntentLedgerJson(next), 'utf8')
  }
  return listWorkspaceIntentLedger(cwd, options)
}

/** Explicit user export: writes merged intent entries to .mio/intent-ledger.json for team sharing. */
export async function exportWorkspaceIntentLedgerToRepo(
  cwd: string,
  options?: { userDataPath?: string }
): Promise<WorkspaceIntentLedgerSnapshot & { exportedCount: number }> {
  if (!cwd.trim()) {
    return { entries: [], repoLedgerPath: '', exportedCount: 0 }
  }
  const targetRepoPath = repoLedgerPath(cwd)
  const [repoEntries, localEntries] = await Promise.all([
    readLedgerFile(targetRepoPath),
    readLedgerFile(localLedgerPath(cwd, options?.userDataPath))
  ])
  const merged = mergeIntentLedgers(repoEntries, localEntries)
  await mkdir(path.dirname(targetRepoPath), { recursive: true })
  await writeFile(targetRepoPath, serializeIntentLedgerJson(merged), 'utf8')
  return {
    entries: mergeScopedIntentLedgers(merged, localEntries),
    repoLedgerPath: targetRepoPath,
    exportedCount: merged.length
  }
}
