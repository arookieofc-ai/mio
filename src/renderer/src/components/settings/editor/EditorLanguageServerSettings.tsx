import { useEffect } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { canonicalLanguageServerLanguage } from '../../../../../shared/editor/language-server-selection'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { translate } from '@/i18n/i18n'
import { isTauriNativeHost } from '@/web/tauri-native-host'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'
import type { LspServerStatus } from '@/store/code-intelligence/code-intelligence-types'
import { Button } from '../../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import { translateSearchKeyword } from '../search/settings-search-keywords'

const LANGUAGE_LABELS = [
  ['typescript', 'TypeScript'],
  ['typescriptreact', 'TypeScript React'],
  ['javascript', 'JavaScript'],
  ['javascriptreact', 'JavaScript React'],
  ['python', 'Python'],
  ['rust', 'Rust'],
  ['go', 'Go'],
  ['c', 'C'],
  ['cpp', 'C++']
] as const

export function getLanguageServerSettingsEntry(t: Translate = translate) {
  return {
    title: t('ideResources.languageServersTitle', 'Language server providers'),
    description: t(
      'ideResources.languageServersDescription',
      'Choose the native LSP provider for each language and manage locally available servers.'
    ),
    keywords: [
      ...translateSearchKeyword('ideResources.languageServersKeywordLsp', 'LSP', undefined, t),
      ...translateSearchKeyword(
        'ideResources.languageServersKeywordLanguageServer',
        'language server',
        undefined,
        t
      ),
      ...translateSearchKeyword(
        'ideResources.languageServersKeywordProvider',
        'provider',
        undefined,
        t
      ),
      ...translateSearchKeyword(
        'ideResources.languageServersKeywordInstall',
        'install',
        undefined,
        t
      ),
      ...translateSearchKeyword(
        'ideResources.languageServersKeywordServerStatus',
        'server status',
        undefined,
        t
      )
    ]
  }
}

function statusLabel(status: LspServerStatus): string {
  switch (status.status) {
    case 'running':
      return 'Running'
    case 'installed':
      return 'Installed'
    case 'onPath':
      return 'On PATH'
    case 'missing':
      return 'Missing'
  }
}

function statusClass(status: LspServerStatus): string {
  return status.status === 'missing' ? 'text-muted-foreground' : 'text-status-success'
}

function serversForLanguage(statuses: LspServerStatus[], language: string): LspServerStatus[] {
  return statuses.filter((status) =>
    status.languages.some((supported) => canonicalLanguageServerLanguage(supported) === language)
  )
}

export function EditorLanguageServerSettings({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const statuses = useCodeIntelligenceStore((state) => state.serverStatuses)
  const refreshServerStatuses = useCodeIntelligenceStore((state) => state.refreshServerStatuses)
  const installServer = useCodeIntelligenceStore((state) => state.installServer)
  const installingServerId = useCodeIntelligenceStore((state) => state.installingServerId)
  const selections = settings.editorLanguageServerSelections ?? {}

  useEffect(() => {
    if (isTauriNativeHost()) {
      void refreshServerStatuses()
    }
  }, [refreshServerStatuses])

  const updateSelection = (language: string, serverId: string): void => {
    const next = { ...selections }
    if (serverId === 'automatic') {
      delete next[language]
    } else {
      next[language] = serverId
    }
    void updateSettings({
      editorLanguageServerSelections: next
    })
  }

  return (
    <SearchableSetting
      {...getLanguageServerSettingsEntry(t)}
      id={GENERAL_SETTING_ANCHORS.editorLanguageServers}
      className="py-3"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">
              {t('ideResources.languageServersTitle', 'Language server providers')}
            </p>
            <p className="text-xs text-muted-foreground">
              {t(
                'ideResources.languageServersDescription',
                'Choose the native LSP provider for each language and manage locally available servers.'
              )}
            </p>
          </div>
          {isTauriNativeHost() ? (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t('ideResources.refreshLanguageServers', 'Refresh language servers')}
              onClick={() => void refreshServerStatuses()}
            >
              <RefreshCw className="size-4" />
            </Button>
          ) : null}
        </div>

        {statuses.length ? (
          <div className="divide-y divide-border rounded-md border border-border">
            {LANGUAGE_LABELS.map(([language, label]) => {
              const options = serversForLanguage(statuses, language)
              if (!options.length) {
                return null
              }
              const selected = selections[language]
              const value = options.some((server) => server.id === selected)
                ? selected
                : 'automatic'
              return (
                <SettingsRow
                  key={language}
                  label={label}
                  description={t(
                    'ideResources.languageServerSelectionDescription',
                    'Provider used for this language when the editor starts native LSP.'
                  )}
                  control={
                    <Select
                      value={value}
                      onValueChange={(serverId) => updateSelection(language, serverId)}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label={t(
                          'ideResources.languageServerSelectLabel',
                          '{{label}} language server',
                          { label }
                        )}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="automatic">
                          {t('ideResources.languageServerAutomatic', 'Automatic')}
                        </SelectItem>
                        {options.map((server) => (
                          <SelectItem
                            key={server.id}
                            value={server.id}
                            description={statusLabel(server)}
                          >
                            {server.displayName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  }
                />
              )
            })}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {isTauriNativeHost()
              ? t('ideResources.languageServersLoading', 'Loading language server status…')
              : t(
                  'ideResources.languageServersDesktopOnly',
                  'Language server management is available in the desktop app.'
                )}
          </p>
        )}

        {statuses.length ? (
          <div className="divide-y divide-border rounded-md border border-border">
            {statuses.map((server) => (
              <div key={server.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm">
                    <span className={`size-1.5 rounded-full bg-current ${statusClass(server)}`} />
                    <span className="truncate font-medium">{server.displayName}</span>
                    <span className="text-xs text-muted-foreground">{statusLabel(server)}</span>
                  </div>
                  <p className="pl-3.5 text-xs text-muted-foreground">
                    {server.languages.join(', ')} · {server.installMethod}
                  </p>
                </div>
                {server.canInstall && server.status === 'missing' ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={installingServerId !== null}
                    onClick={() => void installServer(server.id)}
                  >
                    <Download className="size-3" />
                    {installingServerId === server.id
                      ? t('ideResources.installingLanguageServer', 'Installing…')
                      : t('ideResources.installLanguageServer', 'Install')}
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </SearchableSetting>
  )
}
