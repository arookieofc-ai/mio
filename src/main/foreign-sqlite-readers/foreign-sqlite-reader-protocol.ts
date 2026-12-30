// Keep this Electron-free so both worker and main-process clients can import it.

import type { OpenCodeAccountCapture } from './opencode-account-credentials-result'
import type { OpenCodeSessionCursor } from './opencode-binder-sessions-result'
import type { OpenCodePromptFailureQuery } from './opencode-prompt-failure-result'

type CursorProfileRequest = {
  id: number
  kind: 'cursorProfile'
  dbPath: string
}

type OpenCodeBinderSessionsRequest = {
  id: number
  kind: 'openCodeBinderSessions'
  dbPath: string
  cursor: OpenCodeSessionCursor
}

type OpenCodePromptFailureRequest = OpenCodePromptFailureQuery & {
  id: number
  kind: 'openCodePromptFailure'
}

type OpenCodeGoCredentialRequest = {
  id: number
  kind: 'openCodeGoCredential'
  dbPath: string
}

export type CodexStateThreadDescendant = {
  id: string
  rolloutPath: string | null
}

export type CodexStateThreadInfo =
  | { ok: true; rolloutPath: string | null; children: CodexStateThreadDescendant[] }
  | { ok: false; error: string }

function parseCodexStateThreadDescendant(value: unknown): CodexStateThreadDescendant | null {
  if (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'rolloutPath' in value &&
    (value.rolloutPath === null || typeof value.rolloutPath === 'string')
  ) {
    return { id: value.id, rolloutPath: value.rolloutPath }
  }
  return null
}

export function parseCodexStateThreadInfo(value: unknown): CodexStateThreadInfo | null {
  if (typeof value !== 'object' || value === null || !('ok' in value)) {
    return null
  }
  if (value.ok === false && 'error' in value && typeof value.error === 'string') {
    return { ok: false, error: value.error }
  }
  if (
    value.ok === true &&
    'rolloutPath' in value &&
    'children' in value &&
    (value.rolloutPath === null || typeof value.rolloutPath === 'string') &&
    Array.isArray(value.children)
  ) {
    const children: CodexStateThreadDescendant[] = []
    for (const item of value.children) {
      const parsed = parseCodexStateThreadDescendant(item)
      if (!parsed) {
        return null
      }
      children.push(parsed)
    }
    return { ok: true, rolloutPath: value.rolloutPath, children }
  }
  return null
}

type CodexStateThreadInfoRequest = {
  id: number
  kind: 'codexStateThreadInfo'
  dbPath: string
  threadId: string
}

type OrcaProfileStateRequest = {
  id: number
  kind: 'orcaProfileState'
  dbPath: string
}

type CodexStateDbBackfillRequest = {
  id: number
  kind: 'codexStateDbBackfill'
  codexHomePath: string
  sqliteHomeEnv: string | null
  countSessions: boolean
}

export type ForeignSqliteReaderRequest =
  | CursorProfileRequest
  | OpenCodeBinderSessionsRequest
  | OpenCodePromptFailureRequest
  | OpenCodeGoCredentialRequest
  | (OpenCodeAccountCapture & { id: number; kind: 'openCodeAccountCredentials' })
  | OrcaProfileStateRequest
  | CodexStateThreadInfoRequest
  | CodexStateDbBackfillRequest

export type ForeignSqliteReaderKind = ForeignSqliteReaderRequest['kind']

export type ForeignSqliteReaderResponse =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string }
