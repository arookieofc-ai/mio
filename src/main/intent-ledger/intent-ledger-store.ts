import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import {
  appendIntentLedgerEntry,
  mergeIntentLedgers,
  parseIntentLedgerJson,
  serializeIntentLedgerJson,
  type IntentLedgerEntry
} from '../../shared/intent-ledger/intent-ledger'

const REPO_LEDGER_REL_PATH = path.join('.mio', 'intent-ledger.json')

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

export async function readWorkspaceIntentLedger(
  cwd: string,
  options?: { userDataPath?: string }
): Promise<IntentLedgerEntry[]> {
  if (!cwd.trim()) {
    return []
  }
  const [repoEntries, localEntries] = await Promise.all([
    readLedgerFile(path.join(cwd, REPO_LEDGER_REL_PATH)),
    readLedgerFile(localLedgerPath(cwd, options?.userDataPath))
  ])
  return mergeIntentLedgers(repoEntries, localEntries)
}

export async function recordWorkspaceIntentEntry(
  cwd: string,
  entry: Omit<IntentLedgerEntry, 'id' | 'createdAt'> & { id?: string; createdAt?: number },
  options?: { userDataPath?: string }
): Promise<void> {
  if (!cwd.trim()) {
    return
  }
  const filePath = localLedgerPath(cwd, options?.userDataPath)
  const existing = await readLedgerFile(filePath)
  const next = appendIntentLedgerEntry(existing, {
    ...entry,
    id: entry.id ?? randomUUID(),
    createdAt: entry.createdAt ?? Date.now()
  })
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, serializeIntentLedgerJson(next), 'utf8')
}
