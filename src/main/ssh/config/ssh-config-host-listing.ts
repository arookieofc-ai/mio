import {
  SSH_CONFIG_HOST_RESULT_LIMIT,
  type SshConfigHostListResult,
  type SshConfigHostSummary
} from '../../../shared/remote-runtime/ssh/ssh-types'
import { normalizeSshConfigAlias } from '../../../shared/remote-runtime/ssh/ssh-config-alias'
import { activeSshConfigProxy, type SshConfigHost } from './ssh-config-parser'
import type { SshConnectionStore } from '../targets/ssh-connection-store'

/** One host row for the picker: OpenSSH-effective fields plus how Mio's targets relate to the alias. */
export function toSshConfigHostSummary(
  entry: SshConfigHost,
  mioAliases: ReadonlySet<string>,
  deletedAliases: ReadonlySet<string>
): SshConfigHostSummary {
  const alias = normalizeSshConfigAlias(entry.host)
  const proxyCommand = activeSshConfigProxy(entry.proxyCommand)
  const jumpHost = activeSshConfigProxy(entry.proxyJump)
  return {
    alias: entry.host,
    hostname: entry.hostname || entry.host,
    port: entry.port ?? 22,
    username: entry.user ?? '',
    ...(entry.identityFile === undefined ? {} : { identityFile: entry.identityFile }),
    ...(proxyCommand === undefined ? {} : { proxyCommand }),
    ...(jumpHost === undefined ? {} : { jumpHost }),
    alreadyInMio: mioAliases.has(alias),
    ...(deletedAliases.has(alias) ? { previouslyRemoved: true as const } : {})
  }
}

function matchesConfigHostQuery(host: SshConfigHostSummary, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return true
  }
  return [host.alias, host.hostname, host.username].some((field) =>
    field.toLowerCase().includes(needle)
  )
}

/** Aliases an Mio target already answers for, by config host or by label; both block re-adding. */
export function listClaimedConfigAliases(store: SshConnectionStore): Set<string> {
  const claimed = new Set<string>()
  for (const target of store.listTargets()) {
    const alias = normalizeSshConfigAlias(target.configHost ?? target.label)
    if (alias) {
      claimed.add(alias)
    }
  }
  return claimed
}

/**
 * Read the store's parsed config into picker rows. The route snapshot deduplicates aliases the
 * parser repeats and is refreshed through the same queue imports use, so a list never races one.
 */
export async function listSshConfigHostsForPicker(
  store: SshConnectionStore,
  args?: { query?: string; refresh?: boolean }
): Promise<SshConfigHostListResult> {
  const snapshot = args?.refresh
    ? await store.refreshSshRouteSnapshot()
    : (store.currentSshRouteSnapshot() ?? (await store.refreshSshRouteSnapshot()))
  const mioAliases = listClaimedConfigAliases(store)
  const deletedAliases = new Set(
    store.listSuppressedSshConfigAliases().map((alias) => normalizeSshConfigAlias(alias))
  )
  // Drop parser-level repeats of one alias; the first Host block carries OpenSSH's effective values.
  const seen = new Set<string>()
  const rows: SshConfigHostSummary[] = []
  for (const entry of snapshot.configHosts) {
    const alias = normalizeSshConfigAlias(entry.host)
    if (!alias || seen.has(alias)) {
      continue
    }
    seen.add(alias)
    rows.push(toSshConfigHostSummary(entry, mioAliases, deletedAliases))
  }
  const matches = rows.filter((row) => matchesConfigHostQuery(row, args?.query ?? ''))
  return {
    hosts: matches.slice(0, SSH_CONFIG_HOST_RESULT_LIMIT),
    totalHostCount: rows.length,
    // "New" counts the whole config, not the filtered page: Add all ignores the search box.
    newHostCount: rows.filter((row) => !row.alreadyInMio).length,
    matchCount: matches.length,
    hasMore: matches.length > SSH_CONFIG_HOST_RESULT_LIMIT
  }
}
