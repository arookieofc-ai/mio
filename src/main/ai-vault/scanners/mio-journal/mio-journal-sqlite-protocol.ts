import type {
  AiVaultAgent,
  AiVaultScanIssue,
  AiVaultSession
} from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { extractString } from '../../../../shared/text/trimmed-string'
import { splitWorktreeIdForFilesystem } from '../../../../shared/worktree/id'
import type { TranscriptMessage } from '../../transcripts/session-transcript-consumers'

export type MioJournalDiscoveryRow = {
  sessionId: string
  nativeId: string | null
  agent: AiVaultAgent
  cwd: string | null
  mtimeMs: number
  lastSequence: number
}

export type MioJournalDiscoverValue = {
  rows: MioJournalDiscoveryRow[]
  issues: AiVaultScanIssue[]
}

export type MioJournalCaptureValue = {
  session: AiVaultSession | null
  messages: TranscriptMessage[]
}

export type MioJournalDiscoverRequest = {
  id: number
  kind: 'mioJournalDiscover'
  dbPath: string
  folderWorkspacePathsById?: Readonly<Record<string, string>>
}

export type MioJournalParseRequest = {
  id: number
  kind: 'mioJournalParse'
  dbPath: string
  mioSessionId: string
  platform: NodeJS.Platform
  fullFirstUserPrompt?: boolean
  folderWorkspacePathsById?: Readonly<Record<string, string>>
}

export type MioJournalCaptureRequest = {
  id: number
  kind: 'mioJournalCapture'
  dbPath: string
  mioSessionId: string
  platform: NodeJS.Platform
  folderWorkspacePathsById?: Readonly<Record<string, string>>
}

export type MioJournalSqliteRequest =
  | MioJournalDiscoverRequest
  | MioJournalParseRequest
  | MioJournalCaptureRequest

export type MioJournalSqliteResponse =
  | { id: number; ok: true; kind: 'mioJournalDiscover'; value: MioJournalDiscoverValue }
  | { id: number; ok: true; kind: 'mioJournalParse'; value: AiVaultSession | null }
  | { id: number; ok: true; kind: 'mioJournalCapture'; value: MioJournalCaptureValue }
  | { id: number; ok: false; error: string }

export function isMioJournalSqliteRequest(request: {
  kind: string
}): request is MioJournalSqliteRequest {
  return (
    request.kind === 'mioJournalDiscover' ||
    request.kind === 'mioJournalParse' ||
    request.kind === 'mioJournalCapture'
  )
}

export function resolveMioJournalRecordCwd(
  launchDirectory: string | null,
  workspaceId: string | null,
  workspaceKind: string | null,
  folderWorkspacePathsById?: Readonly<Record<string, string>>
): string | null {
  if (launchDirectory) {
    return launchDirectory
  }
  if (!workspaceId) {
    return null
  }
  if (workspaceKind === 'folder') {
    return extractString(folderWorkspacePathsById?.[workspaceId])
  }
  return splitWorktreeIdForFilesystem(workspaceId)?.worktreePath ?? null
}
