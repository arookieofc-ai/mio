import { emptyOrcaImportAppliedCounts } from '../../../shared/orca-import/orca-import-applied-counts'
import type {
  OrcaImportApplyResult,
  OrcaImportClientKeybindings,
  OrcaImportSelection
} from '../../../shared/orca-import/orca-import-types'
import type { PersistedUIState } from '../../../shared/mio-profiles/persisted-ui-state-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { mergeOrcaKeybindingsIntoMioFile } from './orca-keybindings-import'
import type { OrcaSourceSnapshot } from './orca-source-discovery'
import {
  extractLegacyKeybindings,
  extractOrcaWorkspaceCatalog,
  parseOrcaKeybindingsForImport,
  sanitizeOrcaSettingsForImport,
  sanitizeOrcaUIForImport
} from './orca-state-sanitization'
import { importOrcaSshTargets } from './orca-ssh-targets-import'
import { importOrcaWorkspaces } from './orca-workspace-import'

export type OrcaImportExecutionDeps = {
  store: RuntimeStore
  homeDir: string
  platform: NodeJS.Platform
  notifyReposChanged?: () => void
}

export async function applyOrcaSnapshotToStore(
  deps: OrcaImportExecutionDeps,
  snapshot: OrcaSourceSnapshot,
  selection: OrcaImportSelection
): Promise<OrcaImportApplyResult> {
  const { store, homeDir, platform } = deps
  const applied = emptyOrcaImportAppliedCounts()
  let clientSettings: Partial<GlobalSettings> | undefined
  let clientUI: Partial<PersistedUIState> | undefined
  let clientKeybindings: OrcaImportClientKeybindings | undefined

  if (selection.settings && snapshot.rawState) {
    const sanitized = sanitizeOrcaSettingsForImport(snapshot.rawState.settings)
    if (Object.keys(sanitized).length > 0) {
      if (store.updateSettingsAndFlush) {
        await store.updateSettingsAndFlush(sanitized, { notifyListeners: true })
      } else {
        store.updateSettings?.(sanitized, { notifyListeners: true })
      }
      clientSettings = sanitized
      applied.settingsApplied = true
    }
  }

  if (selection.ui && snapshot.rawState) {
    const sanitizedUI = sanitizeOrcaUIForImport(snapshot.rawState.ui)
    if (Object.keys(sanitizedUI).length > 0) {
      store.updateUI?.(sanitizedUI)
      clientUI = sanitizedUI
      applied.uiApplied = true
    }
  }

  if (selection.keybindings) {
    const legacySettings = extractLegacyKeybindings(snapshot.rawState)
    const parsedKeybindings = parseOrcaKeybindingsForImport(
      snapshot.keybindingsRawText,
      legacySettings,
      platform
    )
    if (parsedKeybindings.overrideCount > 0) {
      clientKeybindings = await mergeOrcaKeybindingsIntoMioFile(homeDir, parsedKeybindings.document)
      applied.keybindingsApplied = true
      applied.keybindingOverrideCount = parsedKeybindings.overrideCount
    }
  }

  const catalog = extractOrcaWorkspaceCatalog(snapshot.rawState)
  let catalogMutated = false

  if (
    selection.sshTargets &&
    (catalog.sshTargets.length > 0 || catalog.deletedSshConfigAliases.length > 0)
  ) {
    const sshOutcome = importOrcaSshTargets(
      store,
      catalog.sshTargets,
      catalog.deletedSshConfigAliases
    )
    applied.sshTargetsImported = sshOutcome.imported
    applied.sshTargetsSkippedExisting = sshOutcome.skippedExisting
    if (sshOutcome.imported > 0 || catalog.deletedSshConfigAliases.length > 0) {
      catalogMutated = true
    }
  }

  if (selection.workspaces && snapshot.rawState) {
    const wsOutcome = importOrcaWorkspaces(store, catalog)
    applied.reposImported = wsOutcome.reposImported
    applied.reposSkippedExisting = wsOutcome.reposSkippedExisting
    applied.folderWorkspacesImported = wsOutcome.folderWorkspacesImported
    applied.folderWorkspacesSkippedExisting = wsOutcome.folderWorkspacesSkippedExisting
    applied.projectGroupsImported = wsOutcome.projectGroupsImported
    applied.worktreeMetaImported = wsOutcome.worktreeMetaImported
    if (
      wsOutcome.reposImported > 0 ||
      wsOutcome.folderWorkspacesImported > 0 ||
      wsOutcome.projectGroupsImported > 0 ||
      wsOutcome.worktreeMetaImported > 0
    ) {
      catalogMutated = true
    }
  }

  await store.flushPendingOrThrowAsync?.()
  if (catalogMutated) {
    deps.notifyReposChanged?.()
  }

  return {
    ok: true,
    sourceDir: snapshot.sourceDir,
    profileId: snapshot.selectedProfileId ?? '',
    applied,
    ...(clientSettings ? { clientSettings } : {}),
    ...(clientUI ? { clientUI } : {}),
    ...(clientKeybindings ? { clientKeybindings } : {})
  }
}
