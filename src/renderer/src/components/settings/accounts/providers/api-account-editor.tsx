import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  requireWslAccountDistro,
  type LocalAccountRuntime
} from '@/lib/provider-accounts/account-runtime-label'
import { readClaudeRunningSessionsPolicy } from '@/lib/provider-accounts/claude-account-switch-sessions'
import {
  getProviderAccountsOwnerKey,
  REMOTE_ACCOUNT_MUTATION_TIMEOUT_MS
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import type {
  ClaudeAccountSelectResult,
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../../../../shared/agent-accounts/managed-account-types'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  OpenCodeProviderSave,
  OpenCodeProviderSettings
} from '../../../../../../shared/rpc-contract/accounts/opencode-provider-params'
import type { MagpieApiProviderImportResult } from '../../../../../../shared/rpc-contract/accounts/magpie-api-import'
import type {
  ClaudeAccountActionRunner,
  CodexAccountActionRunner,
  ProviderAccountAction
} from '../accounts-pane-types'
import { ApiProviderDialog } from './ApiProviderDialog'

// The first WSL operation may need to provision the guest Node runtime.
const WSL_ACCOUNT_TIMEOUT_MS = 300_000

export type ApiAccountEditor =
  | { provider: 'claude' | 'codex' }
  | {
      provider: 'claude' | 'codex'
      accountId: string
      label: string
      settings: OpenCodeProviderSettings
    }

type EditAction = {
  requestId: number
  action: ProviderAccountAction
  setAction: Dispatch<SetStateAction<ProviderAccountAction>>
}

type EditorState = {
  requestId: number
  targetKey: string
  editor: ApiAccountEditor
}

function isExistingApiAccountEditor(
  editor: ApiAccountEditor
): editor is Extract<ApiAccountEditor, { accountId: string }> {
  return 'accountId' in editor
}

async function loadApiAccountSettings({
  target,
  provider,
  accountId,
  timeoutMs,
  onLoaded,
  onError,
  onSettled
}: {
  target: RuntimeClientTarget
  provider: 'claude' | 'codex'
  accountId: string
  timeoutMs: number
  onLoaded: (settings: OpenCodeProviderSettings) => void
  onError: () => void
  onSettled: () => void
}): Promise<void> {
  try {
    const settings = await callRuntimeRpc<OpenCodeProviderSettings>(
      target,
      'accounts.apiProviderGet',
      { provider, accountId },
      { timeoutMs }
    )
    onLoaded(settings)
  } catch {
    onError()
  } finally {
    onSettled()
  }
}

export function useApiAccountEditor({
  target,
  accountRuntime,
  isCurrentTarget,
  claudeAccounts,
  codexAccounts,
  setClaudeAction,
  setCodexAction,
  apiAccountsAvailable,
  accountRuntimeUnavailable,
  runClaudeAccountAction,
  runCodexAccountAction
}: {
  target: RuntimeClientTarget
  accountRuntime: LocalAccountRuntime
  isCurrentTarget: () => boolean
  claudeAccounts: ClaudeRateLimitAccountsState
  codexAccounts: CodexRateLimitAccountsState
  setClaudeAction: Dispatch<SetStateAction<ProviderAccountAction>>
  setCodexAction: Dispatch<SetStateAction<ProviderAccountAction>>
  apiAccountsAvailable: boolean
  accountRuntimeUnavailable: boolean
  runClaudeAccountAction: ClaudeAccountActionRunner
  runCodexAccountAction: CodexAccountActionRunner
}): {
  dialog: React.ReactNode
  sectionModel: {
    apiAccountsAvailable: boolean
    openApiAccountEditor: (provider: 'claude' | 'codex') => void
    importMagpieApiAccounts: (provider: 'claude' | 'codex') => Promise<void>
    editApiAccount: (provider: 'claude' | 'codex', accountId: string) => Promise<void>
  }
} {
  const t = useTranslate()
  const activeTargetKey = JSON.stringify([
    getProviderAccountsOwnerKey(target),
    accountRuntime.runtime,
    accountRuntime.wslDistro
  ])
  const requestSequence = useRef(0)
  const editAction = useRef<EditAction | null>(null)
  const [editorState, setEditorState] = useState<EditorState | null>(null)
  const clearEditAction = useCallback(() => {
    const pending = editAction.current
    if (pending) {
      pending.setAction((current) => (current === pending.action ? 'idle' : current))
      editAction.current = null
    }
  }, [])
  useLayoutEffect(() => {
    return () => {
      requestSequence.current += 1
      clearEditAction()
      setEditorState(null)
    }
  }, [accountRuntimeUnavailable, apiAccountsAvailable, activeTargetKey, clearEditAction])
  const isCurrentRequest = (requestId: number): boolean =>
    apiAccountsAvailable &&
    !accountRuntimeUnavailable &&
    requestId === requestSequence.current &&
    isCurrentTarget()
  const editor =
    apiAccountsAvailable && !accountRuntimeUnavailable && editorState?.targetKey === activeTargetKey
      ? editorState.editor
      : null
  const editorSaveIsCurrent = (): boolean =>
    editorState !== null && isCurrentRequest(editorState.requestId)

  const timeoutMs =
    accountRuntime.runtime === 'wsl' ? WSL_ACCOUNT_TIMEOUT_MS : REMOTE_ACCOUNT_MUTATION_TIMEOUT_MS
  const importTarget =
    accountRuntime.runtime === 'wsl'
      ? {
          target: {
            runtime: 'wsl' as const,
            wslDistro: requireWslAccountDistro(accountRuntime.wslDistro)
          }
        }
      : {}
  function checkSaveTarget(): void {
    if (!editorSaveIsCurrent()) {
      throw new Error('API account editor changed before save')
    }
  }
  function saveTarget(settings: OpenCodeProviderSave) {
    checkSaveTarget()
    if ('accountId' in settings || accountRuntime.runtime === 'host') {
      return {}
    }
    return {
      target: {
        runtime: 'wsl' as const,
        wslDistro: requireWslAccountDistro(accountRuntime.wslDistro)
      }
    }
  }

  const editAccount = async (provider: 'claude' | 'codex', accountId: string): Promise<void> => {
    const source = provider === 'claude' ? claudeAccounts.accounts : codexAccounts.accounts
    const account = source.find((entry) => entry.id === accountId)
    if (
      !account?.apiAccount ||
      !apiAccountsAvailable ||
      accountRuntimeUnavailable ||
      !isCurrentTarget()
    ) {
      return
    }
    const setAction = provider === 'claude' ? setClaudeAction : setCodexAction
    clearEditAction()
    setEditorState(null)
    const requestId = ++requestSequence.current
    const action = `edit:${accountId}` as const
    setAction(action)
    editAction.current = { requestId, action, setAction }
    await loadApiAccountSettings({
      target,
      provider,
      accountId,
      timeoutMs: account.wslDistro ? WSL_ACCOUNT_TIMEOUT_MS : timeoutMs,
      onLoaded: (settings) => {
        if (isCurrentRequest(requestId)) {
          setEditorState({
            requestId,
            targetKey: activeTargetKey,
            editor: {
              provider,
              accountId,
              label: account.displayName?.trim() || account.email,
              settings
            }
          })
        }
      },
      onError: () => {
        if (isCurrentRequest(requestId)) {
          toast.error(
            t(
              'accounts.apiProvider.loadError',
              'Could not load this API account. Check the Mio host version and try again.'
            )
          )
        }
      },
      onSettled: () => {
        if (editAction.current?.requestId === requestId) {
          clearEditAction()
        }
      }
    })
  }

  const importMagpieApiAccounts = async (provider: 'claude' | 'codex'): Promise<void> => {
    if (!apiAccountsAvailable || accountRuntimeUnavailable || !isCurrentTarget()) {
      return
    }
    const importAccounts = async (): Promise<MagpieApiProviderImportResult> => {
      const result = await callRuntimeRpc<MagpieApiProviderImportResult>(
        target,
        'accounts.magpieApiProviderImport',
        { provider, ...importTarget },
        { timeoutMs }
      )
      if (!isCurrentTarget()) {
        throw new Error('API account import changed before completion')
      }
      if (result.imported > 0) {
        toast.success(
          t('accounts.magpieImport.success', 'Imported {{count}} Magpie API accounts.', {
            count: result.imported
          })
        )
      } else if (result.failed > 0) {
        toast.error(t('accounts.magpieImport.failed', 'Magpie API account import failed.'))
      } else {
        toast.info(
          t('accounts.magpieImport.none', 'No new compatible Magpie API accounts were found.')
        )
      }
      return result
    }
    try {
      const importClaudeAccounts = async (): Promise<ClaudeRateLimitAccountsState> => {
        const imported = await importAccounts()
        if (imported.provider !== 'claude') {
          throw new Error('Magpie import returned the wrong provider state')
        }
        return imported.state
      }
      const importCodexAccounts = async (): Promise<CodexRateLimitAccountsState> => {
        const imported = await importAccounts()
        if (imported.provider !== 'codex') {
          throw new Error('Magpie import returned the wrong provider state')
        }
        return imported.state
      }
      await (provider === 'claude'
        ? runClaudeAccountAction('adding', importClaudeAccounts)
        : runCodexAccountAction('adding', importCodexAccounts))
    } catch {
      toast.error(t('accounts.magpieImport.failed', 'Magpie API account import failed.'))
    }
  }

  const account =
    editor && isExistingApiAccountEditor(editor)
      ? {
          accountId: editor.accountId,
          label: editor.label,
          ...editor.settings
        }
      : null
  const dialog = editor ? (
    editor.provider === 'claude' ? (
      <ApiProviderDialog<ClaudeAccountSelectResult>
        provider="claude"
        account={account}
        saveDisabled={accountRuntimeUnavailable}
        onClose={() => {
          requestSequence.current += 1
          setEditorState(null)
        }}
        save={async (settings: OpenCodeProviderSave) => {
          return callRuntimeRpc<ClaudeAccountSelectResult>(
            target,
            'accounts.apiProviderSave',
            {
              provider: 'claude',
              settings,
              ...saveTarget(settings),
              ...(target.kind === 'local'
                ? { movesRunningSessions: true as const }
                : { runningSessions: readClaudeRunningSessionsPolicy() })
            },
            { timeoutMs, beforeSend: checkSaveTarget }
          )
        }}
        onSaved={(next) => {
          if (!editorSaveIsCurrent()) {
            return
          }
          requestSequence.current += 1
          setEditorState(null)
          void runClaudeAccountAction(
            account ? `edit:${account.accountId}` : 'adding',
            async () => next
          )
        }}
      />
    ) : (
      <ApiProviderDialog<CodexRateLimitAccountsState>
        provider="codex"
        account={account}
        saveDisabled={accountRuntimeUnavailable}
        onClose={() => {
          requestSequence.current += 1
          setEditorState(null)
        }}
        save={async (settings: OpenCodeProviderSave) => {
          return callRuntimeRpc<CodexRateLimitAccountsState>(
            target,
            'accounts.apiProviderSave',
            {
              provider: 'codex',
              settings,
              ...saveTarget(settings)
            },
            { timeoutMs, beforeSend: checkSaveTarget }
          )
        }}
        onSaved={(next) => {
          if (!editorSaveIsCurrent()) {
            return
          }
          requestSequence.current += 1
          setEditorState(null)
          void runCodexAccountAction(
            account ? `edit:${account.accountId}` : 'adding',
            async () => next
          )
        }}
      />
    )
  ) : null

  return {
    dialog,
    sectionModel: {
      apiAccountsAvailable,
      openApiAccountEditor: (provider) => {
        if (!apiAccountsAvailable || accountRuntimeUnavailable || !isCurrentTarget()) {
          return
        }
        clearEditAction()
        const requestId = ++requestSequence.current
        setEditorState({
          requestId,
          targetKey: activeTargetKey,
          editor: { provider }
        })
      },
      importMagpieApiAccounts,
      editApiAccount: editAccount
    }
  }
}
