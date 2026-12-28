import { useEffect, useState } from 'react'
import { LanguageServiceUsageList } from './LanguageServiceUsageList'
import { LanguageServerEditor } from './ProjectLanguageServerEditor'
import type { LanguageServiceUsage } from '../../../../../shared/editor/language-service-mode'
import type { editorWorkspaceClient } from '@/lib/editor/file-operations/editor-workspace-client'
import { useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { Plus } from 'lucide-react'
import {
  projectLanguageOptions,
  type ProjectLanguageServer,
  type ProjectLanguageOption,
  type ProjectLanguageOptions
} from '../../../../../shared/rpc-contract/editor/openidea-tools'

export function ProjectLanguageSettings({
  client,
  root,
  options,
  languageServers,
  disabled,
  reload,
  setError
}: {
  options: ProjectLanguageOptions
  client: NonNullable<ReturnType<typeof editorWorkspaceClient>>
  root: string
  languageServers: ProjectLanguageServer[]
  reload: () => void
  setError: (message: string) => void
  disabled: boolean
}) {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const [services, setServices] = useState<LanguageServiceUsage[]>([])
  useEffect(() => {
    let current = true
    let reading = false
    const sample = async () => {
      if (reading) {
        return
      }
      reading = true
      const usage = await client
        .request<LanguageServiceUsage[]>('editor.projectTools', { usage: true })
        .catch(() => null)
      reading = false
      if (current) {
        setServices(Array.isArray(usage) ? usage : [])
      }
    }
    const stop = installWindowVisibilityInterval({
      run: () => void sample(),
      intervalMs: 5_000,
      slowWhileUnfocused: true
    })
    return () => {
      current = false
      stop()
    }
  }, [client, options])
  async function update(option: ProjectLanguageOption, enabled: boolean) {
    setBusy(true)
    setError('')
    try {
      await client.request('editor.installProjectTool', {
        operation: { kind: 'languageOption', expectedRoot: root, option, enabled }
      })
      reload()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
    setBusy(false)
  }
  const labels = {
    workspaceTypeScript: t(
      'ideResources.projectTs',
      'Use workspace TypeScript (including native TypeScript 7)'
    ),
    basedpyright: 'basedpyright',
    pyright: 'Pyright',
    ty: 'ty',
    ruff: 'Ruff'
  }
  return (
    <>
      <LanguageServiceUsageList services={services} />
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">
          {t('ideResources.providers', 'Project language services')}
        </summary>
        <p className="my-2 text-xs text-muted-foreground">
          {t(
            'ideResources.projectHelp',
            'Changes are saved to .openidea/settings.toml. For Python, the first available checker runs in the order below. Ruff also checks projects with Ruff configuration.'
          )}
        </p>
        {projectLanguageOptions.map(
          (option) =>
            options[option] !== undefined && (
              <label key={option} className="flex items-center justify-between gap-2 py-1">
                <span className="min-w-0">{labels[option]}</span>
                <Switch
                  checked={options[option]}
                  disabled={disabled || busy}
                  onCheckedChange={(enabled) => void update(option, enabled)}
                />
              </label>
            )
        )}
      </details>
      <LanguageServerSettings
        client={client}
        root={root}
        languageServers={languageServers}
        disabled={disabled}
        reload={reload}
        setError={setError}
      />
    </>
  )
}

function LanguageServerSettings({
  client,
  root,
  languageServers,
  disabled,
  reload,
  setError
}: {
  client: NonNullable<ReturnType<typeof editorWorkspaceClient>>
  root: string
  languageServers: ProjectLanguageServer[]
  disabled: boolean
  reload: () => void
  setError: (message: string) => void
}) {
  const t = useTranslate()
  const [adding, setAdding] = useState(false)
  return (
    <details open className="text-sm">
      <summary className="cursor-pointer font-medium">
        {t('ideResources.languageServers', 'Language server configuration')}
      </summary>
      <p className="my-2 text-xs text-muted-foreground">
        {t(
          'ideResources.languageServersHelp',
          'Configure the language servers used by this project. Changes are saved to .openidea/settings.toml.'
        )}
      </p>
      <div className="space-y-2">
        {languageServers.map((server) => (
          <LanguageServerEditor
            key={server.id}
            client={client}
            root={root}
            server={server}
            disabled={disabled}
            reload={reload}
            setError={setError}
          />
        ))}
        {!languageServers.length && !adding && (
          <p className="text-xs text-muted-foreground">
            {t(
              'ideResources.noLanguageServers',
              'No language servers are configured for this project.'
            )}
          </p>
        )}
        {adding && (
          <LanguageServerEditor
            key="new"
            client={client}
            root={root}
            server={null}
            disabled={disabled}
            reload={reload}
            setError={setError}
            onDone={() => setAdding(false)}
          />
        )}
        {!adding && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              setError('')
              setAdding(true)
            }}
          >
            <Plus />
            {t('ideResources.addLanguageServer', 'Add language server')}
          </Button>
        )}
      </div>
    </details>
  )
}
