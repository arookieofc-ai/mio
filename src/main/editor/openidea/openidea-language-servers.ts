import type {
  ProjectLanguageServer,
  ToolInstallOperation
} from '../../../shared/rpc-contract/editor/openidea-tools'
import type { startOpenIdeaServer } from './openidea-server'

type Server = ReturnType<typeof startOpenIdeaServer>
type LanguageServerSettings = {
  enabled?: boolean
  command?: string
  args?: string[] | null
  languages?: string[]
  rootMarkers?: string[]
  [key: string]: unknown
}
type Settings = {
  languageServers?: Record<string, LanguageServerSettings>
}

const safeServerId = /^[A-Za-z0-9_-]+$/

function readStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

export async function readLanguageServers(
  server: Server,
  tools: readonly { name: string; displayName: string }[]
): Promise<ProjectLanguageServer[]> {
  const settings = await server.invoke<Settings>('settings_get', {})
  const displayNames = new Map(tools.map((tool) => [tool.name, tool.displayName]))
  return Object.entries(settings.languageServers ?? {}).flatMap(([id, value]) => {
    if (!value || typeof value !== 'object') {
      return []
    }
    const command = typeof value.command === 'string' ? value.command : ''
    if (!command) {
      return []
    }
    const languages = readStringList(value.languages)
    return [
      {
        id,
        displayName: displayNames.get(id) ?? id,
        command,
        args: readStringList(value.args),
        enabled: value.enabled !== false,
        languages,
        rootMarkers: readStringList(value.rootMarkers),
        custom: languages.length > 0,
        editable: safeServerId.test(id)
      }
    ]
  })
}

export async function updateLanguageServer(
  server: Server,
  change: Extract<ToolInstallOperation, { kind: 'languageServer' }>
) {
  const trust = await server.invoke<{ trusted: boolean }>('project_trust_status', {
    path: change.expectedRoot
  })
  if (!trust.trusted) {
    throw new Error('Trust this project before changing its language servers.')
  }
  if (!safeServerId.test(change.server.id)) {
    throw new Error(
      'Language server ids may contain only letters, numbers, hyphens, and underscores.'
    )
  }

  const settings = await server.invoke<Settings>('settings_get', {})
  const current = settings.languageServers?.[change.server.id]
  if (!current && !change.server.languages.length) {
    throw new Error('A new language server needs at least one language id.')
  }

  const value: LanguageServerSettings = {
    ...current,
    enabled: change.server.enabled,
    command: change.server.command.trim(),
    args: change.server.args,
    ...(change.server.languages.length
      ? { languages: change.server.languages, rootMarkers: change.server.rootMarkers }
      : {})
  }
  await server.invoke('settings_set', {
    scope: 'project',
    key: `languageServers.${change.server.id}`,
    value: JSON.stringify(value)
  })
  return { updated: true }
}

export async function removeLanguageServer(
  server: Server,
  change: Extract<ToolInstallOperation, { kind: 'removeLanguageServer' }>
) {
  const trust = await server.invoke<{ trusted: boolean }>('project_trust_status', {
    path: change.expectedRoot
  })
  if (!trust.trusted) {
    throw new Error('Trust this project before changing its language servers.')
  }
  if (!safeServerId.test(change.id)) {
    throw new Error(
      'Language server ids may contain only letters, numbers, hyphens, and underscores.'
    )
  }

  const settings = await server.invoke<Settings>('settings_get', {})
  const current = settings.languageServers?.[change.id]
  if (!current?.languages?.length) {
    throw new Error('Built-in language servers cannot be removed from the project settings.')
  }
  await server.invoke('settings_set', {
    scope: 'project',
    key: `languageServers.${change.id}`,
    value: 'null'
  })
  return { updated: true }
}
