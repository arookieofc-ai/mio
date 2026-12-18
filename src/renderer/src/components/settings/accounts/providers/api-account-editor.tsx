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
import { readClaudeRunningSessionsPolicy } from '@/lib/provider-accounts/claude-account-switch-sessions'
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
import type {
  ClaudeAccountActionRunner,
  CodexAccountActionRunner,
  ProviderAccountAction
} from '../accounts-pane-types'
import { ApiProviderDialog } from './ApiProviderDialog'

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
  editor: ApiAccountEditor
}

function isExistingApiAccountEditor(
  editor: ApiAccountEditor
): editor is Extract<ApiAccountEditor, { accountId: string }> {
  return 'accountId' in editor
}

export function useApiAccountEditor({
  target,
  isCurrentTarget,
  claudeAccounts,
  codexAccounts,
  setClaudeAction,
  setCodexAction,
  apiAccountsAvailable,
  runClaudeAccountAction,
  runCodexAccountAction
}: {
  target: RuntimeClientTarget
  isCurrentTarget: () => boolean
  claudeAccounts: ClaudeRateLimitAccountsState
  codexAccounts: CodexRateLimitAccountsState
  setClaudeAction: Dispatch<SetStateAction<ProviderAccountAction>>
  setCodexAction: Dispatch<SetStateAction<ProviderAccountAction>>
  apiAccountsAvailable: boolean
  runClaudeAccountAction: ClaudeAccountActionRunner
  runCodexAccountAction: CodexAccountActionRunner
}): {
  dialog: React.ReactNode
  sectionModel: {
    apiAccountsAvailable: boolean
    openApiAccountEditor: (provider: 'claude' | 'codex') => void
    editApiAccount: (provider: 'claude' | 'codex', accountId: string) => Promise<void>
  }
} {
  const t = useTranslate()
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
    if (!apiAccountsAvailable) {
      return
    }
    return () => {
      requestSequence.current += 1
      clearEditAction()
    }
  }, [apiAccountsAvailable, clearEditAction])
  const isCurrentRequest = (requestId: number): boolean =>
    apiAccountsAvailable && requestId === requestSequence.current && isCurrentTarget()
  const editor = editorState && isCurrentRequest(editorState.requestId) ? editorState.editor : null
  const editorSaveIsCurrent = (): boolean =>
    editorState !== null && isCurrentRequest(editorState.requestId)

  const editAccount = async (provider: 'claude' | 'codex', accountId: string): Promise<void> => {
    const source = provider === 'claude' ? claudeAccounts.accounts : codexAccounts.accounts
    const account = source.find((entry) => entry.id === accountId)
    if (!account || !apiAccountsAvailable || !isCurrentTarget()) {
      return
    }
    const setAction = provider === 'claude' ? setClaudeAction : setCodexAction
    clearEditAction()
    const requestId = ++requestSequence.current
    const action = `edit:${accountId}` as const
    setAction(action)
    editAction.current = { requestId, action, setAction }
    try {
      const settings = await callRuntimeRpc<OpenCodeProviderSettings>(
        target,
        'accounts.apiProviderGet',
        { provider, accountId }
      )
      if (isCurrentRequest(requestId)) {
        setEditorState({
          requestId,
          editor: {
            provider,
            accountId,
            label: account.displayName?.trim() || account.email,
            settings
          }
        })
      }
    } catch {
      if (isCurrentRequest(requestId)) {
        toast.error(
          t(
            'accounts.apiProvider.loadError',
            'Could not load this API account. Check the Mio host version and try again.'
          )
        )
      }
    } finally {
      if (editAction.current?.requestId === requestId) {
        clearEditAction()
      }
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
        onClose={() => {
          requestSequence.current += 1
          setEditorState(null)
        }}
        save={async (settings: OpenCodeProviderSave) => {
          if (!editorSaveIsCurrent()) {
            throw new Error('API account editor changed before save')
          }
          return callRuntimeRpc<ClaudeAccountSelectResult>(target, 'accounts.apiProviderSave', {
            provider: 'claude',
            settings,
            ...(target.kind === 'local'
              ? { movesRunningSessions: true as const }
              : { runningSessions: readClaudeRunningSessionsPolicy() })
          })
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
        onClose={() => {
          requestSequence.current += 1
          setEditorState(null)
        }}
        save={async (settings: OpenCodeProviderSave) => {
          if (!editorSaveIsCurrent()) {
            throw new Error('API account editor changed before save')
          }
          return callRuntimeRpc<CodexRateLimitAccountsState>(target, 'accounts.apiProviderSave', {
            provider: 'codex',
            settings
          })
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
        if (!apiAccountsAvailable || !isCurrentTarget()) {
          return
        }
        clearEditAction()
        requestSequence.current += 1
        setEditorState({
          requestId: requestSequence.current,
          editor: { provider }
        })
      },
      editApiAccount: editAccount
    }
  }
}
