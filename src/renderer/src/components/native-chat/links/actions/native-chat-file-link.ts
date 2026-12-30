import { routeNativeChatHref } from '../../../../../../shared/native-chat/file-access/native-chat-href-routing'
import type { NativeChatHrefRoute } from '../../../../../../shared/native-chat/file-access/native-chat-href-routing'
import { WINDOWS_DRIVE_PATH_PREFIX } from '../../../../../../shared/file-links/file-uri-path'
import { normalizeAbsolutePath } from '../../../../../../shared/file-links/file-link-path-normalization'
import {
  parseExplicitFileLinkTarget,
  resolveExplicitFileLinkTarget,
  resolveExplicitFileLinkTargetPath
} from '../../../../../../shared/file-links/explicit-file-link-target'
import type { NativeChatFileLinkContext } from './native-chat-file-link-context'

import type { FileRangeEnd } from '../../../../../../shared/file-links/file-link-location'

export type NativeChatResolvedFileLink = {
  rangeEnd?: FileRangeEnd
  absolutePath: string
  line: number | null
  column: number | null
  /** The link names a directory by its trailing separator; the popover can say "Open folder". */
  isDirectoryHint?: true
}

function hasDirectorySeparator(pathText: string): boolean {
  return /[\\/]$/.test(pathText)
}

function resolvePathText(
  pathText: string,
  fallback: Extract<NativeChatHrefRoute, { kind: 'file' }>,
  context: NativeChatFileLinkContext
): NativeChatResolvedFileLink | null {
  const parsed = parseExplicitFileLinkTarget(pathText, { allowRelativeDirectoryPath: true })
  if (!parsed) {
    return null
  }
  // Explicit agent-authored hrefs bypass automatic terminal-detection filename filters.
  const resolved = resolveExplicitFileLinkTarget(parsed, context.pathBase ?? context.worktreePath)
  if (!resolved) {
    return null
  }
  return {
    absolutePath: resolved.absolutePath,
    line: resolved.line ?? fallback.line,
    column: resolved.line === null ? (fallback.column ?? null) : resolved.column,
    rangeEnd: resolved.line === null ? fallback.rangeEnd : resolved.rangeEnd,
    ...(hasDirectorySeparator(pathText) ? { isDirectoryHint: true as const } : {})
  }
}

// Chats open a drive-letter workspace as native Windows (no WSL mapping), so URL-style /D:/… there is D:.
function routeNativeChatFileHref(
  href: string | undefined,
  worktreePath: string
): NativeChatHrefRoute {
  const route = routeNativeChatHref(href)
  return route.kind === 'file' &&
    WINDOWS_DRIVE_PATH_PREFIX.test(route.pathText) &&
    normalizeAbsolutePath(worktreePath)?.rootKind === 'windows'
    ? { ...route, pathText: route.pathText.slice(1) }
    : route
}

export function resolveNativeChatFileLink(
  href: string | undefined,
  context: NativeChatFileLinkContext | null
): NativeChatResolvedFileLink | null {
  if (!context) {
    return null
  }
  const base = context.pathBase ?? context.worktreePath
  const route = routeNativeChatFileHref(href, base)
  if (route.kind !== 'file') {
    return null
  }
  if (route.pathKind === 'literal') {
    const absolutePath = resolveExplicitFileLinkTargetPath(route.pathText, base)
    return absolutePath
      ? {
          absolutePath,
          line: route.line,
          column: route.column ?? null,
          rangeEnd: route.rangeEnd,
          ...(hasDirectorySeparator(route.pathText) ? { isDirectoryHint: true as const } : {})
        }
      : null
  }
  return resolvePathText(route.pathText, route, context)
}
