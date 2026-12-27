import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { Save, Trash2, X } from 'lucide-react'
import type { editorWorkspaceClient } from '@/lib/editor/file-operations/editor-workspace-client'
import type { ProjectLanguageServer } from '../../../../../shared/rpc-contract/editor/openidea-tools'

type Client = NonNullable<ReturnType<typeof editorWorkspaceClient>>

const parseLines = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

async function saveLanguageServer(
  client: Client,
  root: string,
  server: {
    id: string
    command: string
    args: string[]
    enabled: boolean
    languages: string[]
    rootMarkers: string[]
  }
) {
  return client.request('editor.installProjectTool', {
    operation: { kind: 'languageServer', expectedRoot: root, server }
  })
}

async function removeLanguageServer(client: Client, root: string, id: string) {
  return client.request('editor.installProjectTool', {
    operation: { kind: 'removeLanguageServer', expectedRoot: root, id }
  })
}

export function LanguageServerEditor({
  client,
  root,
  server,
  disabled,
  reload,
  setError,
  onDone
}: {
  client: Client
  root: string
  server: ProjectLanguageServer | null
  disabled: boolean
  reload: () => void
  setError: (message: string) => void
  onDone?: () => void
}) {
  const t = useTranslate()
  const [id, setId] = useState(server?.id ?? '')
  const [command, setCommand] = useState(server?.command ?? '')
  const [args, setArgs] = useState(server?.args.join('\n') ?? '')
  const [enabled, setEnabled] = useState(server?.enabled ?? true)
  const [languages, setLanguages] = useState(server?.languages.join('\n') ?? '')
  const [rootMarkers, setRootMarkers] = useState(server?.rootMarkers.join('\n') ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setLocalError] = useState('')

  useEffect(() => {
    setId(server?.id ?? '')
    setCommand(server?.command ?? '')
    setArgs(server?.args.join('\n') ?? '')
    setEnabled(server?.enabled ?? true)
    setLanguages(server?.languages.join('\n') ?? '')
    setRootMarkers(server?.rootMarkers.join('\n') ?? '')
  }, [server])

  if (server && !server.editable) {
    return (
      <div className="rounded-md border border-border px-3 py-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-medium">{server.displayName}</p>
            <p className="font-mono text-xs text-muted-foreground">{server.id}</p>
          </div>
          <span className="text-xs text-muted-foreground">
            {t('ideResources.readOnlyLanguageServer', 'Read-only')}
          </span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {t(
            'ideResources.unsupportedLanguageServerId',
            'This server id cannot be edited from the project settings UI.'
          )}
        </p>
      </div>
    )
  }

  async function save() {
    const nextId = id.trim()
    const nextCommand = command.trim()
    const nextLanguages = parseLines(languages)
    if (!nextId || !nextCommand || (!server && !nextLanguages.length)) {
      setLocalError(
        !nextId
          ? t('ideResources.languageServerIdRequired', 'Enter a server id.')
          : !nextCommand
            ? t('ideResources.languageServerCommandRequired', 'Enter a command.')
            : t('ideResources.languageServerLanguageRequired', 'Add at least one language id.')
      )
      return
    }
    setBusy(true)
    setLocalError('')
    setError('')
    try {
      await saveLanguageServer(client, root, {
        id: nextId,
        command: nextCommand,
        args: parseLines(args),
        enabled,
        languages: nextLanguages,
        rootMarkers: parseLines(rootMarkers)
      })
      setBusy(false)
      onDone?.()
      reload()
    } catch (reason) {
      setBusy(false)
      setLocalError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  async function remove() {
    if (!server) {
      onDone?.()
      return
    }
    setBusy(true)
    setLocalError('')
    setError('')
    try {
      await removeLanguageServer(client, root, server.id)
      setBusy(false)
      reload()
    } catch (reason) {
      setBusy(false)
      setLocalError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  return (
    <div className="rounded-md border border-border px-3 py-3">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {server?.displayName ||
              id.trim() ||
              t('ideResources.newLanguageServer', 'New language server')}
          </p>
          <p className="text-xs text-muted-foreground">
            {server?.custom
              ? t('ideResources.customProjectLanguageServer', 'Custom · Project scope')
              : t('ideResources.projectLanguageServer', 'Project scope')}
          </p>
        </div>
        <Switch
          checked={enabled}
          disabled={disabled || busy}
          aria-label={t('ideResources.enableLanguageServer', 'Enable language server')}
          onCheckedChange={setEnabled}
        />
      </div>
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-xs font-medium">{t('ideResources.serverId', 'Server id')}</span>
          <Input
            value={id}
            disabled={disabled || busy || Boolean(server)}
            onChange={(event) => setId(event.target.value)}
            placeholder={t('ideResources.commandPlaceholder', 'rust-analyzer')}
            variant="code"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium">
              {t('ideResources.displayName', 'Display name')}
            </span>
            <p className="min-h-9 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
              {server?.displayName ||
                id.trim() ||
                t('ideResources.displayNameFromId', 'Uses the server id')}
            </p>
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium">{t('ideResources.scope', 'Scope')}</span>
            <p className="min-h-9 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
              {t('ideResources.projectScope', 'Project')}
            </p>
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-xs font-medium">{t('ideResources.command', 'Command')}</span>
          <Input
            value={command}
            disabled={disabled || busy}
            onChange={(event) => setCommand(event.target.value)}
            placeholder={t('ideResources.commandPlaceholder', 'rust-analyzer')}
            variant="code"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium">{t('ideResources.arguments', 'Arguments')}</span>
          <Textarea
            value={args}
            disabled={disabled || busy}
            onChange={(event) => setArgs(event.target.value)}
            placeholder={t('ideResources.argumentsPlaceholder', 'One argument per line')}
            rows={3}
            variant="code"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium">{t('ideResources.languages', 'Languages')}</span>
            <Textarea
              value={languages}
              disabled={disabled || busy || Boolean(server && !server.custom)}
              onChange={(event) => setLanguages(event.target.value)}
              placeholder={t('ideResources.languagesPlaceholder', 'One language id per line')}
              rows={3}
              variant="code"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium">
              {t('ideResources.rootMarkers', 'Root markers')}
            </span>
            <Textarea
              value={rootMarkers}
              disabled={disabled || busy || Boolean(server && !server.custom)}
              onChange={(event) => setRootMarkers(event.target.value)}
              placeholder={t('ideResources.rootMarkersPlaceholder', 'One marker per line')}
              rows={3}
              variant="code"
            />
          </label>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={disabled || busy} onClick={() => void save()}>
          <Save />
          {t('ideResources.saveLanguageServer', 'Save')}
        </Button>
        {server?.custom && (
          <Button
            type="button"
            size="sm"
            variant="ghost-destructive"
            disabled={disabled || busy}
            onClick={() => void remove()}
          >
            <Trash2 />
            {t('ideResources.removeLanguageServer', 'Remove')}
          </Button>
        )}
        {!server && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => onDone?.()}
          >
            <X />
            {t('ideResources.cancelLanguageServer', 'Cancel')}
          </Button>
        )}
      </div>
    </div>
  )
}
