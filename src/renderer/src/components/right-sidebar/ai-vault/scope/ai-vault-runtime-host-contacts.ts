import { useAppStore } from '@/store/index'
import {
  readRuntimeHostContact,
  type RuntimeHostContact
} from '@/runtime/hosts/connections/runtime-host-contact-regained'
import {
  ALL_EXECUTION_HOSTS_SCOPE,
  parseExecutionHostId,
  type ExecutionHostScope
} from '../../../../../../shared/execution-host/execution-host'
import type { AiVaultListResult } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'

export type RuntimeHostContacts = ReadonlyMap<string, RuntimeHostContact>

/** Contact with each runtime host the scope scans, read as its scan is requested. */
export function readRuntimeHostContactsInScope(scope: ExecutionHostScope): RuntimeHostContacts {
  const host = parseExecutionHostId(scope)
  const environmentIds =
    scope === ALL_EXECUTION_HOSTS_SCOPE
      ? useAppStore.getState().runtimeEnvironments.map((environment) => environment.id)
      : host?.kind === 'runtime'
        ? [host.environmentId]
        : []
  return new Map(environmentIds.map((id) => [id, readRuntimeHostContact(id)]))
}

/**
 * The contact of each runtime host the result could not reach, as of its request; absent when there is none.
 * A host the catalog did not list yet at request time falls back to its contact now, so its next regain rescans.
 */
export function collectRuntimeHostIssueContacts(
  result: AiVaultListResult,
  contactsAtRequest: RuntimeHostContacts
): RuntimeHostContacts | undefined {
  const runtimeHostIssueContacts = new Map<string, RuntimeHostContact>()
  for (const issue of result.issues) {
    const host = issue.kind === 'host' ? parseExecutionHostId(issue.executionHostId) : null
    if (host?.kind === 'runtime') {
      runtimeHostIssueContacts.set(
        host.environmentId,
        contactsAtRequest.get(host.environmentId) ?? readRuntimeHostContact(host.environmentId)
      )
    }
  }
  return runtimeHostIssueContacts.size > 0 ? runtimeHostIssueContacts : undefined
}

export function sameRuntimeHostContacts(
  a: RuntimeHostContacts | undefined,
  b: RuntimeHostContacts | undefined
): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b || a.size !== b.size) {
    return false
  }
  for (const [environmentId, contact] of a) {
    const other = b.get(environmentId)
    if (other?.marks !== contact.marks || other.wslReady !== contact.wslReady) {
      return false
    }
  }
  return true
}
