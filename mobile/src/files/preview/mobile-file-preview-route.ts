import type { ExecutionHostId } from '../../../../src/shared/execution-host/execution-host'
import type { Translate } from '../../i18n/mobile-i18n'
import type { ParsedFileLinkLocation } from '../../../../src/shared/file-links/file-link-location'

export function mobileFilePositionParams({
  line,
  column,
  rangeEnd
}: Omit<ParsedFileLinkLocation, 'pathText'>) {
  return {
    ...(line !== null ? { line: String(line) } : {}),
    ...(column !== null ? { column: String(column) } : {}),
    ...(rangeEnd ? { endLine: String(rangeEnd.line) } : {}),
    ...(rangeEnd?.column ? { endColumn: String(rangeEnd.column) } : {})
  }
}

export type MobileFilePreviewParamValue = string | string[] | undefined

export type MobileFilePreviewRouteParams = {
  hostId: string
  executionHost?: ExecutionHostId
  worktreeId: string
  relativePath?: string
  source?: 'worktree' | 'terminalArtifact' | 'chatAttachment'
  absolutePath?: string
  grantId?: string
  terminal?: string
  pathText?: string
  cwd?: string
  nativeChatTab?: string
  nativeChatSession?: string
  line?: string
  column?: string
  endLine?: string
  endColumn?: string
  name?: string
  worktreeName?: string
}

export type MobileFilePreviewRouteState =
  | { ok: true; params: MobileFilePreviewRouteParams }
  | { ok: false; message: string }

export type MobileFilePreviewHref = {
  pathname: '/h/[hostId]/files/preview/[worktreeId]'
  params: MobileFilePreviewRouteParams
}

export type MobileFilePreviewSearchParams = Partial<
  Record<keyof MobileFilePreviewRouteParams, MobileFilePreviewParamValue>
>

function singleParam(value: MobileFilePreviewParamValue): string | null {
  return typeof value === 'string' ? value : null
}

function optionalSingleParam(value: MobileFilePreviewParamValue): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export function normalizeMobileFilePreviewRouteParams(
  params: MobileFilePreviewSearchParams,
  t: Translate
): MobileFilePreviewRouteState {
  const hostId = singleParam(params.hostId)
  const worktreeId = singleParam(params.worktreeId)
  const relativePath = singleParam(params.relativePath)
  const source = singleParam(params.source)
  const absolutePath = singleParam(params.absolutePath)
  const grantId = singleParam(params.grantId)
  if (!hostId || !worktreeId) {
    return {
      ok: false,
      message: 'Unable to load preview'
    }
  }
  if (source === 'chatAttachment') {
    return absolutePath
      ? {
          ok: true,
          params: {
            hostId,
            worktreeId,
            source,
            absolutePath,
            name: optionalSingleParam(params.name)
          }
        }
      : {
          ok: false,
          message: t('files.filePreviewScreen.loadFailed', 'Unable to load preview')
        }
  }
  if (source === 'terminalArtifact') {
    if (!absolutePath || !grantId) {
      return {
        ok: false,
        message: 'Unable to load preview'
      }
    }
    return {
      ok: true,
      params: {
        hostId,
        worktreeId,
        source,
        absolutePath,
        grantId,
        terminal: optionalSingleParam(params.terminal),
        pathText: optionalSingleParam(params.pathText),
        cwd: optionalSingleParam(params.cwd),
        nativeChatTab: optionalSingleParam(params.nativeChatTab),
        nativeChatSession: optionalSingleParam(params.nativeChatSession),
        line: optionalSingleParam(params.line),
        column: optionalSingleParam(params.column),
        endLine: optionalSingleParam(params.endLine),
        endColumn: optionalSingleParam(params.endColumn),
        name: optionalSingleParam(params.name),
        worktreeName: optionalSingleParam(params.worktreeName)
      }
    }
  }
  if (!relativePath) {
    return {
      ok: false,
      message: 'Unable to load preview'
    }
  }
  return {
    ok: true,
    params: {
      hostId,
      worktreeId,
      relativePath,
      source: 'worktree',
      line: optionalSingleParam(params.line),
      column: optionalSingleParam(params.column),
      endLine: optionalSingleParam(params.endLine),
      endColumn: optionalSingleParam(params.endColumn),
      name: optionalSingleParam(params.name),
      worktreeName: optionalSingleParam(params.worktreeName)
    }
  }
}

// Bridge params are strings; omit absent values so URLSearchParams preserves the native screen’s missing-versus-empty semantics.
export function mobileFilePreviewShellParams(
  params: MobileFilePreviewRouteParams
): Record<string, string> {
  const { hostId: _hostId, worktreeId: _worktreeId, ...rest } = params
  return Object.fromEntries(
    Object.entries(rest).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]]))
  )
}

export function createMobileFilePreviewHref(
  params: MobileFilePreviewRouteParams
): MobileFilePreviewHref {
  return {
    pathname: '/h/[hostId]/files/preview/[worktreeId]',
    params
  }
}

export function displayNameFromPreviewPath(relativePath: string): string {
  return relativePath.split(/[\\/]/).findLast(Boolean) ?? relativePath
}
