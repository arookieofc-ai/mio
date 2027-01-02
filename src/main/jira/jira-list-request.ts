import type { JiraClientForSite } from './authenticated-request'
import { clearToken, getClients, isAuthError } from './client'
import { requireStrictJiraSite } from './jira-read-failure'
import { acquire, release } from './request-queue'

export async function readJiraList<T>(
  siteId: string | null | undefined,
  strict: boolean,
  label: string,
  read: (entry: JiraClientForSite) => Promise<T[]>
): Promise<T[]> {
  const entries = await getClients(siteId)
  requireStrictJiraSite(entries, siteId, strict)
  const entry = entries[0]
  return entry ? runJiraListRequest(entry, strict, label, read) : []
}

export async function runJiraListRequest<T>(
  entry: JiraClientForSite,
  strict: boolean,
  label: string,
  read: (entry: JiraClientForSite) => Promise<T[]>
): Promise<T[]> {
  await acquire()
  try {
    return await read(entry)
  } catch (error) {
    if (isAuthError(error)) {
      await clearToken(entry)
      throw error
    }
    console.warn(`[jira] ${label} failed:`, error)
    if (strict) {
      throw error
    }
    return []
  } finally {
    release()
  }
}
