import { mkdirSync } from 'node:fs'
import { fileErrorPath } from '../../../filesystem/file-write-error'
import type { AgentHookInstallStatus } from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { createManagedCommandMatcher } from '../../../agent-hooks/installation/commands/managed-hook-command-matching'
import { writeManagedScript } from '../../../agent-hooks/installation/scripts/managed-hook-script-write'
import { readHooksJsonWithRaw } from '../../../agent-hooks/installation/configuration/hooks-json-read'
import { syncSystemConfigIntoManagedCodexHome } from '../../configuration/settings/codex-config-mirror'
import { upsertHookTrustEntries, type CodexTrustEntry } from '../../trust/toml/config-toml-trust'
import { getExplicitHomeCodexHookSourcePath as getCodexExplicitHomeHookSourcePath } from '../../trust/identity/codex-trust-identity'
import {
  CODEX_EVENTS,
  CODEX_EVENT_LABEL,
  getCodexConfigTomlPath,
  getConfigPath,
  getManagedScriptPath,
  writeCodexHooksJson
} from '../definitions/codex-hook-definition'
import { buildCodexHookCommand as getManagedCommand } from '../definitions/codex-hook-command-form'
import { getCodexManagedScriptFileName } from '../definitions/codex-hook-identity'
import { getManagedScript } from '../definitions/codex-hook-script'
import type { CodexHookHashes } from '../../trust/hooks/codex-hook-trust-derivation'
import { writeCodexHookApprovalsBeforeEntries } from '../../trust/hooks/codex-hook-approval-first-write'
import { removeStaleRuntimeHookTrustEntries } from '../../trust/hooks/codex-hook-trust-cleanup'
import {
  promoteCodexRuntimeHookApprovalsToSystem,
  snapshotCodexRuntimeHookTrustProvenance
} from '../../trust/hooks/hook-trust-promotion'
import {
  getRuntimeHooksWithSystemUserHooks,
  moveMirroredRuntimeUserTrustAfterManagedStatusHook
} from '../../trust/hooks/codex-hook-user-mirroring'
import { getSystemCodexHomePath } from '../../configuration/homes/codex-home-paths'
import { codexHookStatus, codexHooksReadError } from '../definitions/codex-hook-install-status'
import { installCodexHookEvents, stripRetiredCodexHookEvents } from './codex-managed-hook-events'

export type CodexHookPassEffects =
  | { kind: 'status'; status: AgentHookInstallStatus; cleanupFirst?: boolean }
  | { kind: 'written'; complete: boolean }

/** An install pass's file effects, up to legacy cleanup; synchronous so it runs on the Codex trust worker. */
export function writeCodexHookInstallEffects(
  runtimeHomePath: string,
  hashes: CodexHookHashes
): CodexHookPassEffects {
  const configPath = getConfigPath(runtimeHomePath)
  const scriptPath = getManagedScriptPath()
  // Save in-Mio approvals before rewriting their runtime positions or cleaning stale trust.
  let complete = promoteCodexRuntimeHookApprovalsToSystem(runtimeHomePath)
  const { config, unparsable } = readHooksJsonWithRaw(configPath)
  if (!config) {
    return {
      kind: 'status',
      status: codexHooksReadError(configPath, unparsable)
    }
  }

  // Match by filename to catch older builds' commands and relocated userData paths.
  const isManagedCommand = createManagedCommandMatcher(getCodexManagedScriptFileName())
  const command = getManagedCommand(scriptPath)
  const hookPlan = getRuntimeHooksWithSystemUserHooks(config.hooks, isManagedCommand, configPath)
  if (!hookPlan) {
    return {
      kind: 'status',
      status: codexHookStatus(configPath, 'error', false, 'Could not read system Codex hooks.json')
    }
  }
  const nextHooks = hookPlan.hooks
  stripRetiredCodexHookEvents(nextHooks, isManagedCommand)

  const listedLabels = new Set(
    CODEX_EVENTS.map((eventName) => CODEX_EVENT_LABEL[eventName]).filter(
      (label) => hashes[label] !== undefined
    )
  )
  const mirroredUserTrustEntries = moveMirroredRuntimeUserTrustAfterManagedStatusHook(
    hookPlan.trustEntries,
    listedLabels
  )
  // The enabled state goes in the first write so an interrupted pass never leaves a disable enabled.
  const mirroredTrustEntries: CodexTrustEntry[] = mirroredUserTrustEntries.map(
    ({ entry, enabled }) => ({ ...entry, enabled })
  )
  const managedTrustEntries = installCodexHookEvents(
    nextHooks,
    isManagedCommand,
    command,
    getCodexExplicitHomeHookSourcePath(configPath),
    { kind: 'local', hashes }
  )
  const trustEntries: CodexTrustEntry[] = [...mirroredTrustEntries, ...managedTrustEntries]
  const tomlPath = getCodexConfigTomlPath(runtimeHomePath)

  config.hooks = nextHooks
  writeManagedScript(scriptPath, getManagedScript())
  try {
    // Config mirroring and approvals need the home before hooks.json creates it.
    mkdirSync(runtimeHomePath, { recursive: true })
    const mirrored = syncSystemConfigIntoManagedCodexHome({
      runtimeHomePath,
      systemHomePath: getSystemCodexHomePath()
    })
    complete = mirrored && complete
    writeCodexHookApprovalsBeforeEntries(
      tomlPath,
      managedTrustEntries,
      () => writeCodexHooksJson(configPath, nextHooks),
      configPath
    )
  } catch (error) {
    return { kind: 'status', status: trustWriteError(configPath, false, error) }
  }
  try {
    // Reconcile revoked system approvals too; retaining old runtime trust would leave hooks approved.
    upsertHookTrustEntries(tomlPath, mirroredTrustEntries)
    removeStaleRuntimeHookTrustEntries(tomlPath, configPath, trustEntries)
  } catch (error) {
    return { kind: 'status', status: trustWriteError(configPath, true, error) }
  }
  const snapshotted = snapshotCodexRuntimeHookTrustProvenance(runtimeHomePath)
  return { kind: 'written', complete: complete && snapshotted }
}

export function trustWriteError(
  configPath: string,
  managedHooksPresent: boolean,
  error: unknown
): AgentHookInstallStatus {
  const source = typeof error === 'object' && error !== null ? error : {}
  const code = 'code' in source ? source.code : undefined
  return {
    agent: 'codex',
    state: 'error',
    configPath: fileErrorPath(error) || configPath,
    ...(typeof code === 'string' ? { errorCode: code } : {}),
    managedHooksPresent,
    detail: `Codex hooks could not be written: ${error instanceof Error ? error.message : String(error)}`
  }
}
