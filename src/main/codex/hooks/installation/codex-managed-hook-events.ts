import {
  removeManagedCommands,
  stripManagedHookEntries,
  type ManagedCommandPredicate
} from '../../../agent-hooks/installation/commands/managed-hook-command-matching'
import type { HookDefinition } from '../../../agent-hooks/installation/configuration/hook-config-schema'
import type { CodexHookHashes } from '../../trust/hooks/codex-hook-trust-derivation'
import type { CodexTrustEntry } from '../../trust/toml/config-toml-trust'
import {
  CODEX_EVENTS,
  CODEX_EVENT_LABEL,
  buildCodexManagedHook
} from '../definitions/codex-hook-definition'

type HookTarget =
  | { kind: 'local'; hashes: CodexHookHashes }
  | { kind: 'wsl' }
  | { kind: 'remote'; redirected: boolean }

/** Keep the installed group and its positional trust key together. */
export function installCodexHookEvents(
  hooks: Record<string, HookDefinition[]>,
  isManagedCommand: ManagedCommandPredicate,
  command: string,
  sourcePath: string,
  target: HookTarget
): CodexTrustEntry[] {
  // Plain SSH appends. Runtime homes report status before slow user hooks.
  const append = target.kind === 'remote' && !target.redirected
  const entries: CodexTrustEntry[] = []
  for (const eventName of CODEX_EVENTS) {
    const current = Array.isArray(hooks[eventName]) ? hooks[eventName] : []
    const cleaned = removeManagedCommands(current, isManagedCommand)
    const eventLabel = CODEX_EVENT_LABEL[eventName]
    const trustedHash = target.kind === 'local' ? target.hashes[eventLabel] : undefined
    if (target.kind === 'local' && trustedHash === undefined) {
      // Unlisted events cannot run Mio's hook without review, if at all.
      if (cleaned.length > 0) {
        hooks[eventName] = cleaned
      } else {
        delete hooks[eventName]
      }
      continue
    }
    const hook = buildCodexManagedHook(command, eventName)
    const definition = { hooks: [hook] }
    hooks[eventName] = append ? [...cleaned, definition] : [definition, ...cleaned]
    if (trustedHash === null) {
      // Listed entries without hashes need no approval.
      continue
    }
    entries.push({
      sourcePath,
      eventLabel,
      groupIndex: append ? cleaned.length : 0,
      handlerIndex: 0,
      command,
      timeoutSec: hook.timeout,
      statusMessage: hook.statusMessage,
      ...(trustedHash === undefined ? {} : { trustedHash }),
      // Only local and remote installs override Codex's /hooks off switch.
      ...(target.kind === 'wsl' ? {} : { enabled: true })
    })
  }
  return entries
}

export function stripRetiredCodexHookEvents(
  hooks: Record<string, HookDefinition[]>,
  isManagedCommand: ManagedCommandPredicate
): void {
  stripManagedHookEntries(hooks, isManagedCommand, new Set<string>(CODEX_EVENTS))
}
