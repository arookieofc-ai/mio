import {
  extractUncShareHost,
  normalizeAllowedUncHosts,
  normalizeUncHostKey
} from '../../../../../shared/file-access/unc-host'

const sessionApprovedUncHosts = new Set<string>()
let persistedApprovedUncHosts: string[] | null = null

/** Persisted approvals load from settings once; an unhydrated read keeps the cache unset. */
function persistedHosts(): string[] {
  if (persistedApprovedUncHosts !== null) {
    return persistedApprovedUncHosts
  }
  let settings: { allowedUncHosts?: unknown } | null = null
  try {
    settings = window.api?.settings?.getSync?.() ?? null
  } catch {
    settings = null
  }
  if (!settings) {
    return []
  }
  persistedApprovedUncHosts = normalizeAllowedUncHosts(settings.allowedUncHosts) ?? []
  return persistedApprovedUncHosts
}

export function isUncHostApprovedForAccess(host: string): boolean {
  const key = normalizeUncHostKey(host)
  if (!key) {
    return false
  }
  return sessionApprovedUncHosts.has(key) || persistedHosts().includes(key)
}

export function approveUncHostForAccess(host: string): void {
  const key = normalizeUncHostKey(host)
  if (key) {
    sessionApprovedUncHosts.add(key)
  }
}

export function approvedUncHostsForAccess(): string[] {
  return [...new Set([...sessionApprovedUncHosts, ...persistedHosts()])]
}

/** A native picker or drop chose this path, so its server is trusted for this session. */
export function approveUncPathForAccess(filePath: string): void {
  if (
    typeof navigator === 'undefined' ||
    !navigator.userAgent.includes('Windows') ||
    typeof filePath !== 'string'
  ) {
    return
  }
  const host = extractUncShareHost(filePath)
  if (host) {
    approveUncHostForAccess(host)
  }
}

/** Session approval applies immediately even when settings persistence fails. */
export async function persistUncHostApproval(host: string): Promise<void> {
  const key = normalizeUncHostKey(host)
  if (!key) {
    return
  }
  approveUncHostForAccess(key)
  const existing = persistedHosts()
  if (existing.includes(key)) {
    return
  }
  const next = [...existing, key]
  persistedApprovedUncHosts = next
  try {
    await window.api?.settings?.set({ allowedUncHosts: next })
  } catch {
    // Session approval still covers this run; the preference just did not persist.
  }
}

export function clearUncHostApprovalsForTest(): void {
  sessionApprovedUncHosts.clear()
  persistedApprovedUncHosts = null
}
