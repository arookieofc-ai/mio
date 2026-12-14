import type { OrcaImportAppliedCounts } from './orca-import-types'

export function emptyOrcaImportAppliedCounts(): OrcaImportAppliedCounts {
  return {
    settingsApplied: false,
    uiApplied: false,
    keybindingsApplied: false,
    keybindingOverrideCount: 0,
    reposImported: 0,
    reposSkippedExisting: 0,
    folderWorkspacesImported: 0,
    folderWorkspacesSkippedExisting: 0,
    projectGroupsImported: 0,
    worktreeMetaImported: 0,
    sshTargetsImported: 0,
    sshTargetsSkippedExisting: 0
  }
}
