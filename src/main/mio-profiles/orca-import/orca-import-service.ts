import { emptyOrcaImportAppliedCounts } from '../../../shared/orca-import/orca-import-applied-counts'
import type {
  OrcaImportApplyArgs,
  OrcaImportApplyResult,
  OrcaImportInspectArgs,
  OrcaImportPreview,
  OrcaImportSelection
} from '../../../shared/orca-import/orca-import-types'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { applyOrcaSnapshotToStore } from './orca-import-apply'
import { loadOrcaSourceSnapshot, type OrcaSqliteStateReader } from './orca-source-discovery'
import {
  extractLegacyKeybindings,
  extractOrcaWorkspaceCatalog,
  parseOrcaKeybindingsForImport,
  sanitizeOrcaSettingsForImport,
  sanitizeOrcaUIForImport
} from './orca-state-sanitization'

export type OrcaImportServiceDeps = {
  store: RuntimeStore
  currentUserDataPath: string
  homeDir: string
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  notifyReposChanged?: () => void
  readSqliteState?: OrcaSqliteStateReader
}

export function isCurrentMioProfileEmpty(store: RuntimeStore): boolean {
  return (
    store.getRepos().length === 0 &&
    (store.getFolderWorkspaces?.().length ?? 0) === 0 &&
    (store.getSshTargets?.().length ?? 0) === 0 &&
    (store.getProjectGroups?.().length ?? 0) === 0
  )
}

export async function inspectOrcaImport(
  deps: OrcaImportServiceDeps,
  args?: OrcaImportInspectArgs
): Promise<OrcaImportPreview> {
  const snapshot = await loadOrcaSourceSnapshot({
    sourceDir: args?.sourceDir,
    profileId: args?.profileId,
    currentUserDataPath: deps.currentUserDataPath,
    homeDir: deps.homeDir,
    platform: deps.platform,
    env: deps.env,
    readSqliteState: deps.readSqliteState
  })

  const sanitizedSettings = sanitizeOrcaSettingsForImport(snapshot.rawState?.settings)
  const sanitizedUI = sanitizeOrcaUIForImport(snapshot.rawState?.ui)
  const legacyKeybindings = extractLegacyKeybindings(snapshot.rawState)
  const keybindings = parseOrcaKeybindingsForImport(
    snapshot.keybindingsRawText,
    legacyKeybindings,
    deps.platform
  )
  const catalog = extractOrcaWorkspaceCatalog(snapshot.rawState)
  const hasWorkspaces =
    catalog.repos.length > 0 ||
    catalog.folderWorkspaces.length > 0 ||
    catalog.projectGroups.length > 0 ||
    Object.keys(catalog.worktreeMeta).length > 0

  return {
    found: snapshot.found,
    sourceDir: snapshot.sourceDir,
    defaultSourceDir: snapshot.defaultSourceDir,
    isCustomSourceDir: snapshot.isCustomSourceDir,
    profiles: snapshot.profiles,
    selectedProfileId: snapshot.selectedProfileId,
    storageKind: snapshot.storageKind,
    keybindingsPath: snapshot.keybindingsPath,
    available: {
      settings: Object.keys(sanitizedSettings).length > 0,
      ui: Object.keys(sanitizedUI).length > 0,
      keybindings: keybindings.overrideCount > 0,
      keybindingOverrideCount: keybindings.overrideCount,
      workspaces: hasWorkspaces,
      repoCount: catalog.repos.length,
      folderWorkspaceCount: catalog.folderWorkspaces.length,
      projectGroupCount: catalog.projectGroups.length,
      worktreeMetaCount: Object.keys(catalog.worktreeMeta).length,
      sshTargets: catalog.sshTargets.length > 0,
      sshTargetCount: catalog.sshTargets.length
    },
    currentMioProfileEmpty: isCurrentMioProfileEmpty(deps.store),
    ...(snapshot.error ? { error: snapshot.error } : {})
  }
}

export async function applyOrcaImport(
  deps: OrcaImportServiceDeps,
  args: OrcaImportApplyArgs
): Promise<OrcaImportApplyResult> {
  const snapshot = await loadOrcaSourceSnapshot({
    sourceDir: args.sourceDir,
    profileId: args.profileId,
    currentUserDataPath: deps.currentUserDataPath,
    homeDir: deps.homeDir,
    platform: deps.platform,
    env: deps.env,
    readSqliteState: deps.readSqliteState
  })

  if (!snapshot.found) {
    return {
      ok: false,
      sourceDir: snapshot.sourceDir,
      profileId: snapshot.selectedProfileId ?? '',
      applied: emptyOrcaImportAppliedCounts(),
      error: snapshot.error ?? 'No Orca data found to import.'
    }
  }

  const selection: OrcaImportSelection = {
    settings: args.categories.settings === true,
    ui: args.categories.ui === true,
    keybindings: args.categories.keybindings === true,
    workspaces: args.categories.workspaces === true,
    sshTargets: args.categories.sshTargets === true
  }

  return applyOrcaSnapshotToStore(
    {
      store: deps.store,
      homeDir: deps.homeDir,
      platform: deps.platform,
      notifyReposChanged: deps.notifyReposChanged
    },
    snapshot,
    selection
  )
}
