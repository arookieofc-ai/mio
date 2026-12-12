/** List source-path locations and deliberate exceptions for export rewriting. */

/** Rewrite absolute/maybe-absolute values only when absolute; relative paths stay relative and URLs change only for file:. */
export type MiodMigrationPathForm = 'absolute' | 'maybe-absolute' | 'relative' | 'url'

/** Rebuild composite ids only when their embedded path changes. */
type CompositeKind =
  /** `<repoId>::<path>`, optionally `::workspace:<uuid>` for a folder project. */
  | 'worktree-id'
  /** A worktree id, `worktree:<worktreeId>` or `folder:<id>`. */
  | 'owner-key'
  /** `<owner key>@@<id>` when minted by Mio; anything else is opaque. */
  | 'pty-session-id'
  /** `editor:<enc worktreeId>:<enc runtime>:<enc filePath>`, a raw absolute path, or an opaque id. */
  | 'editor-file-id'

export type MiodMigrationPathFieldKind = MiodMigrationPathForm | CompositeKind

function sessionField(path: string, kind: MiodMigrationPathFieldKind) {
  return { at: `dormantState.workspaceSession.${path}`, kind }
}

function clientField(path: string, kind: MiodMigrationPathFieldKind) {
  return { at: `dormantState.clientState.${path}`, kind }
}

/** Locations use . for properties, [] for items, {} for values and final {key} for keys; leave missing/null values alone. */
export const MIOD_MIGRATION_PATH_FIELDS: readonly {
  at: string
  kind: MiodMigrationPathFieldKind
}[] = [
  { at: 'repositories[].path', kind: 'absolute' },
  { at: 'repositories[].folderUpgradeGitRootPath', kind: 'absolute' },
  { at: 'repositories[].worktreeBasePath', kind: 'maybe-absolute' },
  { at: 'repositories[].externalWorktreeInboxBaselinePaths[]', kind: 'absolute' },
  { at: 'repositories[].importedExternalWorktreePaths[]', kind: 'absolute' },
  { at: 'repositories[].symlinkPaths[]', kind: 'relative' },
  { at: 'repositories[].customWorktreeVisibilitySources[].rootPath', kind: 'absolute' },
  { at: 'projectGroups[].parentPath', kind: 'absolute' },
  { at: 'folderWorkspaces[].folderPath', kind: 'absolute' },
  { at: 'folderWorkspaces[].diffComments[].worktreeId', kind: 'worktree-id' },
  { at: 'folderWorkspaces[].diffComments[].filePath', kind: 'relative' },
  { at: 'folderWorkspaces[].diffComments[].oldPath', kind: 'relative' },

  { at: 'dormantState.worktreeMeta[].worktreeId', kind: 'worktree-id' },
  { at: 'dormantState.worktreeMeta[].meta.priorWorktreeIds[]', kind: 'worktree-id' },
  { at: 'dormantState.worktreeMeta[].meta.sparseDirectories[]', kind: 'relative' },
  { at: 'dormantState.worktreeMeta[].meta.diffComments[].worktreeId', kind: 'worktree-id' },
  { at: 'dormantState.worktreeMeta[].meta.diffComments[].filePath', kind: 'relative' },
  { at: 'dormantState.worktreeMeta[].meta.diffComments[].oldPath', kind: 'relative' },
  { at: 'dormantState.worktreeMeta[].meta.mobileDiffReview.files{}.filePath', kind: 'relative' },
  { at: 'dormantState.worktreeMeta[].meta.mobileDiffReview.files{}.oldPath', kind: 'relative' },
  { at: 'dormantState.worktreeLineage[].worktreeId', kind: 'worktree-id' },
  { at: 'dormantState.worktreeLineage[].lineage.worktreeId', kind: 'worktree-id' },
  { at: 'dormantState.worktreeLineage[].lineage.parentWorktreeId', kind: 'worktree-id' },
  { at: 'dormantState.workspaceLineage[].childWorkspaceKey', kind: 'owner-key' },
  { at: 'dormantState.workspaceLineage[].lineage.childWorkspaceKey', kind: 'owner-key' },
  { at: 'dormantState.workspaceLineage[].lineage.parentWorkspaceKey', kind: 'owner-key' },

  sessionField('activeWorktreeId', 'worktree-id'),
  sessionField('activeWorkspaceKey', 'owner-key'),
  sessionField('tabsByWorktree{key}', 'owner-key'),
  sessionField('tabsByWorktree{}[].worktreeId', 'worktree-id'),
  sessionField('tabsByWorktree{}[].startupCwd', 'absolute'),
  sessionField('tabsByWorktree{}[].ptyId', 'pty-session-id'),
  sessionField('activeWorktreeIdsOnShutdown[]', 'worktree-id'),
  sessionField('openFilesByWorktree{key}', 'owner-key'),
  sessionField('openFilesByWorktree{}[].filePath', 'absolute'),
  sessionField('openFilesByWorktree{}[].relativePath', 'relative'),
  sessionField('openFilesByWorktree{}[].worktreeId', 'worktree-id'),
  sessionField('activeFileIdByWorktree{key}', 'owner-key'),
  sessionField('activeFileIdByWorktree{}', 'editor-file-id'),
  sessionField('markdownFrontmatterVisible{key}', 'editor-file-id'),
  sessionField('browserTabsByWorktree{key}', 'owner-key'),
  sessionField('browserTabsByWorktree{}[].worktreeId', 'worktree-id'),
  sessionField('browserTabsByWorktree{}[].url', 'url'),
  ...sessionDocLocationFields('browserTabsByWorktree{}[].docLocation'),
  sessionField('browserPagesByWorkspace{}[].worktreeId', 'worktree-id'),
  sessionField('browserPagesByWorkspace{}[].url', 'url'),
  ...sessionDocLocationFields('browserPagesByWorkspace{}[].docLocation'),
  ...sessionConversionOriginFields('browserPagesByWorkspace{}[].convertedFrom'),
  ...sessionConversionOriginFields('browserPagesByWorkspace{}[].convertedTo'),
  sessionField('activeBrowserTabIdByWorktree{key}', 'owner-key'),
  sessionField('clientHostedBrowserPagesByWorktree{key}', 'owner-key'),
  sessionField('clientHostedBrowserCloseIntentsByEnvironment{}[].worktreeId', 'worktree-id'),
  sessionField('activeTabTypeByWorktree{key}', 'owner-key'),
  sessionField('browserUrlHistory[].url', 'url'),
  ...sessionDocLocationFields('workspaceDocHistory[].docLocation'),
  sessionField('activeTabIdByWorktree{key}', 'owner-key'),
  sessionField('unifiedTabs{key}', 'owner-key'),
  sessionField('unifiedTabs{}[].id', 'editor-file-id'),
  sessionField('unifiedTabs{}[].entityId', 'editor-file-id'),
  sessionField('unifiedTabs{}[].worktreeId', 'worktree-id'),
  sessionField('tabGroups{key}', 'owner-key'),
  sessionField('tabGroups{}[].worktreeId', 'worktree-id'),
  sessionField('tabGroups{}[].activeTabId', 'editor-file-id'),
  sessionField('tabGroups{}[].tabOrder[]', 'editor-file-id'),
  sessionField('tabGroups{}[].recentTabIds[]', 'editor-file-id'),
  sessionField('tabGroupLayouts{key}', 'owner-key'),
  sessionField('activeGroupIdByWorktree{key}', 'owner-key'),
  sessionField('lastVisitedAtByWorktreeId{key}', 'owner-key'),
  sessionField('defaultTerminalTabsAppliedByWorktreeId{key}', 'owner-key'),
  sessionField('sleepingAgentSessionsByPaneKey{}.worktreeId', 'worktree-id'),
  sessionField('sleepingAgentSessionsByPaneKey{}.providerSession.transcriptPath', 'absolute'),
  sessionField('sleepingAgentSessionsByPaneKey{}.providerSession.cwd', 'absolute'),
  sessionField('sleepingAgentSessionsByPaneKey{}.launchConfig.ompResumeFilePath', 'absolute'),
  sessionField('terminalSurfaceTombstonesByPaneKey{}.worktreeId', 'worktree-id'),
  sessionField('terminalSurfaceTombstonesByPaneKey{}.ptyId', 'pty-session-id'),
  sessionField('closedTerminalTabTombstonesByTabId{}.worktreeId', 'worktree-id'),

  { at: 'dormantState.automations[].workspaceId', kind: 'owner-key' },
  { at: 'dormantState.automations[].runContext.path', kind: 'absolute' },
  { at: 'dormantState.automationRuns[].workspaceId', kind: 'owner-key' },
  { at: 'dormantState.automationRuns[].runContext.path', kind: 'absolute' },
  { at: 'dormantState.automationRuns[].terminalPtyId', kind: 'pty-session-id' },
  { at: 'dormantState.automationRuns[].terminalSessionId', kind: 'pty-session-id' },

  clientField('mobileClientTabSelectionsByDeviceId{}{key}', 'owner-key'),
  clientField('mobileClientTabSelectionsByDeviceId{}{}.activeTabId', 'editor-file-id'),
  clientField('mobileClientTabSelectionsByDeviceId{}{}.activeTabIdByGroupId{}', 'editor-file-id'),
  clientField('mobileClientTabSelectionsByDeviceId{}{}.recentTabIds[]', 'editor-file-id'),
  clientField('uiRouting.lastActiveWorktreeId', 'worktree-id'),
  clientField('uiRouting.showDotfilesByWorktree{key}', 'owner-key'),
  clientField('clientHostedBrowserCloseIntents[].worktreeId', 'worktree-id')
]

function sessionDocLocationFields(at: string): { at: string; kind: MiodMigrationPathFieldKind }[] {
  return [
    sessionField(`${at}.worktreeId`, 'worktree-id'),
    sessionField(`${at}.filePath`, 'absolute')
  ]
}

function sessionConversionOriginFields(
  at: string
): { at: string; kind: MiodMigrationPathFieldKind }[] {
  return [...sessionDocLocationFields(`${at}.docLocation`), sessionField(`${at}.url`, 'url')]
}
