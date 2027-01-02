import { workspaceMethod } from '../method-by-permission'
import { resolveRuntimeCodexConfigSyncStatus } from '../../../../codex/configuration/settings/codex-config-sync-status'

export const CODEX_CONFIG_SYNC_METHODS = [
  workspaceMethod('codexConfigSync.status', null, async (_params, { runtime }) =>
    resolveRuntimeCodexConfigSyncStatus(runtime)
  )
]
