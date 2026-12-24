import type {
  ProjectLanguageOptions,
  ToolInstallOperation
} from '../../../shared/rpc-contract/editor/openidea-tools'
import type { startOpenIdeaServer } from './openidea-server'

type Server = ReturnType<typeof startOpenIdeaServer>
type Settings = {
  languages: { typescript: { version: string } }
  languageServers: Record<string, { enabled?: boolean }>
}

export async function readLanguageOptions(
  server: Server
): Promise<ProjectLanguageOptions | undefined> {
  const settings = await server.invoke<Settings>('settings_get', {}).catch(() => null)
  if (!settings?.languages?.typescript || !settings.languageServers) {
    return
  }
  const version = settings.languages.typescript.version
  const options: ProjectLanguageOptions = {}
  if (version === 'bundled' || version === 'workspace') {
    options.workspaceTypeScript = version === 'workspace'
  }
  for (const name of ['basedpyright', 'pyright', 'ty', 'ruff'] as const) {
    options[name] = settings.languageServers[name]?.enabled !== false
  }
  return options
}

export async function updateLanguageOption(
  server: Server,
  change: Extract<ToolInstallOperation, { kind: 'languageOption' }>
) {
  const { expectedRoot, option, enabled } = change
  const trust = await server.invoke<{ trusted: boolean }>('project_trust_status', {
    path: expectedRoot
  })
  if (!trust.trusted) {
    throw new Error('Trust this project before changing its language services.')
  }
  const current = await readLanguageOptions(server)
  if (current?.[option] === undefined) {
    throw new Error('The project language configuration changed. Refresh the tool list.')
  }
  const typescript = option === 'workspaceTypeScript'
  const key = typescript ? 'languages.typescript.version' : `languageServers.${option}.enabled`
  const value = typescript ? (enabled ? 'workspace' : 'bundled') : enabled
  await server.invoke('settings_set', { scope: 'project', key, value: JSON.stringify(value) })
  return { updated: true }
}
