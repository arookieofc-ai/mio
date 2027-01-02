import { existsSync } from 'node:fs'
import {
  createManagedCommandMatcher,
  stripManagedHookEntries
} from '../../../agent-hooks/installation/commands/managed-hook-command-matching'
import { readHooksJsonWithRaw } from '../../../agent-hooks/installation/configuration/hooks-json-read'
import type { CodexHookHashes } from '../../trust/hooks/codex-hook-trust-derivation'
import { removeRuntimeManagedHookTrustEntries } from '../../trust/hooks/codex-hook-trust-cleanup'
import { getConfigPath, writeCodexHooksJson } from '../definitions/codex-hook-definition'
import { getCodexManagedScriptFileName } from '../definitions/codex-hook-identity'
import type { CodexHookPassEffects } from './codex-hook-install-effects'
import { codexHooksReadError } from '../definitions/codex-hook-install-status'

/**
 * Removes Mio's managed hooks and their trust from one home and keeps the user's own hooks.
 * Needs no system source, so it still works when ~/.codex/hooks.json is unreadable.
 */
export function stripCodexManagedHookEffects(
  runtimeHomePath: string,
  codexHashes: readonly CodexHookHashes[]
): CodexHookPassEffects {
  const configPath = getConfigPath(runtimeHomePath)
  const configExists = existsSync(configPath)
  const { config, unparsable } = readHooksJsonWithRaw(configPath)
  if (!config) {
    return {
      kind: 'status',
      // A malformed runtime file must not skip legacy cleanup after disabling.
      cleanupFirst: true,
      status: codexHooksReadError(configPath, unparsable)
    }
  }
  const nextHooks = { ...config.hooks }
  // Match by filename to remove older builds' hooks even after script relocation.
  const isManagedCommand = createManagedCommandMatcher(getCodexManagedScriptFileName())
  stripManagedHookEntries(nextHooks, isManagedCommand)
  if (configExists) {
    // Strip top-level plugin metadata that makes Codex reject hooks.json.
    writeCodexHooksJson(configPath, nextHooks)
  }
  removeRuntimeManagedHookTrustEntries(configPath, codexHashes, runtimeHomePath)
  return { kind: 'written', complete: true }
}
