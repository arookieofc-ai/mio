// Translate server layout IDs into existing mirror IDs without remount; layout.apply uses the inverse rules. Frames lack handles, so bind each (host tab, leaf) from session.tabs.

import {
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { toRemoteRuntimePtyId } from '../../../../../shared/remote-runtime/remote-runtime-pty-id'
import type { TabContentType } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { toWebTerminalSurfaceTabId } from '../../../../../shared/workspace-layout/terminal-surface-id'
import { ownedEditorFileId } from '../../../../../shared/workspace-session/workspace-session-pane-ownership'
import type {
  PublishedEditorFile,
  PublishedPane,
  PublishedTab,
  PublishedWorkspaceLayout
} from '../../../../../shared/workspace-layout/published-layout/workspace-layout-published'
import {
  applyWorkspaceLayoutRecordChange,
  diffPublishedLayouts,
  indexPublishedLayout,
  type IndexedLayoutRecords,
  type WorkspaceLayoutRecordChange
} from '../../../../../shared/workspace-layout/published-layout/workspace-layout-records'
import type {
  WorkspaceLayoutChangeFrame,
  WorkspaceLayoutRecordsFrame
} from '../../../../../shared/workspace-layout/published-layout/workspace-layout-stream-frames'

/** Which tab ids a kind changes: a terminal's take the mirror's surface prefix, others keep theirs. */
const TAB_ID_RULES: Record<TabContentType, 'terminal' | 'kept'> = {
  terminal: 'terminal',
  editor: 'kept',
  diff: 'kept',
  'conflict-review': 'kept',
  'check-details': 'kept',
  'git-graph': 'kept',
  'agent-session': 'kept',
  browser: 'kept',
  simulator: 'kept',
  room: 'kept'
}

function isKnownTabKind(kind: string): kind is TabContentType {
  return Object.hasOwn(TAB_ID_RULES, kind)
}

function tabIdRule(kind: string): 'terminal' | 'kept' {
  const rule = isKnownTabKind(kind) ? TAB_ID_RULES[kind] : undefined
  if (!rule) {
    // A newer server's tab kind: drawing it under raw ids would mix two id spaces.
    throw new Error(`server layout: unknown tab kind ${kind}`)
  }
  return rule
}

/** Pre-index a server layout's editor files once so translating all tabs stays O(tabs + files). */
function createDesktopEditorEntityIdResolver(
  layout: PublishedWorkspaceLayout,
  environmentId: string
): (entityId: string) => string {
  const barePaths = new Set(layout.editorFiles.map((candidate) => candidate.filePath))
  let byOwnedId: Map<string, string> | null = null
  return (entityId: string): string => {
    let filePath: string | null = null
    if (entityId.startsWith('editor:')) {
      if (!byOwnedId) {
        byOwnedId = new Map()
        for (const candidate of layout.editorFiles) {
          const owned = ownedEditorFileId(
            candidate.filePath,
            layout.worktreeId,
            candidate.runtimeEnvironmentId
          )
          if (!byOwnedId.has(owned)) {
            byOwnedId.set(owned, candidate.filePath)
          }
        }
      }
      filePath = byOwnedId.get(entityId) ?? null
    }
    filePath ??= barePaths.has(entityId) ? entityId : null
    return filePath === null
      ? entityId
      : ownedEditorFileId(filePath, layout.worktreeId, environmentId)
  }
}

/** The handle session.tabs gives a server terminal tab's pane; null while it has none. */
export type ServerTerminalHandleOf = (hostTabId: string, leafId: string) => string | null

function desktopPane(
  pane: PublishedPane,
  hostTabId: string,
  environmentId: string,
  handleOf: ServerTerminalHandleOf
): PublishedPane {
  const { ptyId, ptyGeneration, ...rest } = pane
  const handle = ptyId ? handleOf(hostTabId, pane.leafId) : null
  // A bound pane without a handle yet shows as pending, as the mirror's `pending-handle` does.
  return handle
    ? {
        ...rest,
        ptyId: toRemoteRuntimePtyId(handle, environmentId),
        ...(ptyGeneration !== undefined ? { ptyGeneration } : {})
      }
    : rest
}

function desktopTab(
  tab: PublishedTab,
  host: ExecutionHostId,
  environmentId: string,
  handleOf: ServerTerminalHandleOf,
  resolveEditorEntityId: (entityId: string) => string
): PublishedTab {
  const terminal = tabIdRule(tab.kind) === 'terminal'
  return {
    ...tab,
    // The mirror names a terminal tab by its terminal's id alone, tab-bar entry included.
    id: terminal ? toWebTerminalSurfaceTabId(tab.entityId) : tab.id,
    entityId: terminal
      ? toWebTerminalSurfaceTabId(tab.entityId)
      : tab.kind === 'editor'
        ? resolveEditorEntityId(tab.entityId)
        : tab.entityId,
    executionHostId: host,
    ...(tab.terminal
      ? {
          terminal: {
            ...tab.terminal,
            panes: tab.terminal.panes.map((pane) =>
              desktopPane(pane, tab.entityId, environmentId, handleOf)
            )
          }
        }
      : {})
  }
}

function desktopEditorFile(file: PublishedEditorFile, environmentId: string): PublishedEditorFile {
  // The server's SSH target names a host of the server's, never one of this desktop's.
  const { externalSshTargetId: _serverTarget, ...rest } = file
  return { ...rest, runtimeEnvironmentId: environmentId }
}

/** One workspace of a server's frames under this desktop's ids. */
export function serverLayoutForDesktop(
  layout: PublishedWorkspaceLayout,
  environmentId: string,
  handleOf: ServerTerminalHandleOf
): PublishedWorkspaceLayout {
  const host = toRuntimeExecutionHostId(environmentId)
  const resolveEditorEntityId = createDesktopEditorEntityIdResolver(layout, environmentId)
  const terminalEntityByTabId = new Map(
    layout.tabs
      .filter((tab) => tabIdRule(tab.kind) === 'terminal')
      .map((tab) => [tab.id, tab.entityId])
  )
  const tabId = (id: string) => {
    const entityId = terminalEntityByTabId.get(id)
    return entityId === undefined ? id : toWebTerminalSurfaceTabId(entityId)
  }
  return {
    ...layout,
    groups: layout.groups.map((group) => ({ ...group, tabIds: group.tabIds.map(tabId) })),
    tabs: layout.tabs.map((tab) =>
      desktopTab(tab, host, environmentId, handleOf, resolveEditorEntityId)
    ),
    editorFiles: layout.editorFiles.map((file) => desktopEditorFile(file, environmentId)),
    browserTabs: layout.browserTabs
  }
}

/** Translate a desktop editor file id to the server's local id when a record names it. */
export function serverEditorFileId(
  fileId: string,
  worktreeId: string,
  files: readonly Pick<PublishedEditorFile, 'filePath' | 'runtimeEnvironmentId'>[]
): string {
  const file = files.find(
    (candidate) =>
      ownedEditorFileId(candidate.filePath, worktreeId, candidate.runtimeEnvironmentId) === fileId
  )
  return file ? ownedEditorFileId(file.filePath, worktreeId, undefined) : fileId
}

/** One server stream's frames under desktop ids, and the changes a new terminal handle makes. */
export type ServerLayoutFrameTranslator = {
  translate: (frame: WorkspaceLayoutChangeFrame) => WorkspaceLayoutChangeFrame
  /** A records frame binding the panes whose handle session.tabs changed; null when none did. */
  rebind: (key: string) => WorkspaceLayoutRecordsFrame | null
  /** The workspaces the server's stream holds now. */
  keys: () => string[]
  /** A desktop tab id as this server's latest frames name it; null when they hold no such tab. */
  serverTabId: (key: string, desktopTabId: string) => string | null
  /** A server tab id under desktop ids; unchanged when the frames hold no such tab. */
  desktopTabId: (key: string, serverTabId: string) => string
  /** A workspace as the server publishes it, under the server's ids. */
  serverLayout: (key: string) => PublishedWorkspaceLayout | undefined
}

/** Retain server workspace copies and re-diff under desktop IDs; group/tab references depend on records a single delta may omit. */
export function createServerLayoutFrameTranslator(
  environmentId: string,
  handleOf: (worktreeId: string) => ServerTerminalHandleOf
): ServerLayoutFrameTranslator {
  const server = new Map<string, PublishedWorkspaceLayout>()
  const desktop = new Map<string, Translated>()
  /** The last server frame's stream identity, which a desktop-made frame repeats. */
  let position = { epoch: '', seq: 0 }

  const show = (key: string, layout: PublishedWorkspaceLayout): Translated => {
    const translated = serverLayoutForDesktop(layout, environmentId, handleOf(layout.worktreeId))
    const entry = { layout: translated, index: indexPublishedLayout(translated) }
    server.set(key, layout)
    desktop.set(key, entry)
    return entry
  }
  const drop = (key: string): void => {
    server.delete(key)
    desktop.delete(key)
  }
  const changeTo = (
    key: string,
    layout: PublishedWorkspaceLayout
  ): WorkspaceLayoutRecordChange[] => {
    const before = desktop.get(key)
    const after = show(key, layout)
    const diff = diffPublishedLayouts(key, before?.index ?? null, after.index, after.layout)
    return diff ? [diff] : []
  }

  const recordChange = (change: WorkspaceLayoutRecordChange): WorkspaceLayoutRecordChange[] => {
    if (change.change === 'removed') {
      drop(change.key)
      return [change]
    }
    if (change.change === 'layout') {
      return [{ ...change, layout: show(change.key, change.layout).layout }]
    }
    // Throws for a change that does not fit: the stream then resubscribes for a snapshot.
    return changeTo(change.key, applyWorkspaceLayoutRecordChange(server.get(change.key), change)!)
  }

  return {
    translate: (frame) => {
      switch (frame.type) {
        case 'snapshot':
          server.clear()
          desktop.clear()
          position = { epoch: frame.epoch ?? '', seq: frame.seq ?? 0 }
          return {
            ...frame,
            workspaces: frame.workspaces.map(({ key, layout }) => ({
              key,
              layout: show(key, layout).layout
            }))
          }
        case 'workspace':
          return { ...frame, layout: show(frame.key, frame.layout).layout }
        case 'removed':
          drop(frame.key)
          return frame
        case 'records':
          position = { epoch: frame.epoch, seq: frame.seq }
          return { ...frame, workspaces: frame.workspaces.flatMap(recordChange) }
      }
    },
    keys: () => [...server.keys()],
    // Both copies list the same tabs in the same order (serverLayoutForDesktop maps one to one).
    serverTabId: (key, desktopTabId) => {
      const index = desktop.get(key)?.layout.tabs.findIndex((tab) => tab.id === desktopTabId) ?? -1
      return index < 0 ? null : (server.get(key)?.tabs[index]?.id ?? null)
    },
    desktopTabId: (key, serverTabId) => {
      const index = server.get(key)?.tabs.findIndex((tab) => tab.id === serverTabId) ?? -1
      return index < 0 ? serverTabId : (desktop.get(key)?.layout.tabs[index]?.id ?? serverTabId)
    },
    serverLayout: (key) => server.get(key),
    rebind: (key) => {
      const layout = server.get(key)
      const workspaces = layout ? changeTo(key, layout) : []
      return workspaces.length > 0 ? { type: 'records', ...position, workspaces } : null
    }
  }
}

type Translated = { layout: PublishedWorkspaceLayout; index: IndexedLayoutRecords | null }
