import { useCallback, useMemo, useRef, type Ref } from 'react'
import { useComposedRefs } from 'radix-ui/internal'
import { useAppStore } from '@/store'
import { findWorktreeById } from '@/store/github/refresh/worktree-refresh'
import { cn } from '@/lib/class-names'
import { formatNativeChatFileReference } from '../../../../shared/native-chat/input/composer/agent-image-paste'
import { useTranslate } from '@/i18n/use-translate'
import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { NativeChatComposer } from '../native-chat/composer/NativeChatComposer'
import type { NativeChatComposerHandle } from '../native-chat/composer/native-chat-composer-types'
import type { NativeChatStructuredComposerTransport } from '../native-chat/composer/submit/native-chat-structured-composer-transport'
import type { NativeChatComposerNotice } from '../native-chat/composer/controls/native-chat-composer-notice'
import { useNativeChatComposerError } from '../native-chat/composer/controls/use-native-chat-composer-notice'
import { nativeChatLaunchPromptDraftScopeKey } from '../native-chat/drafts/native-chat-launch-draft-source'
import {
  readNativeChatComposerDraft,
  clearNativeChatComposerDraftIfUnchanged
} from '../native-chat/drafts/native-chat-composer-draft-store'
import { rememberSentPrompt } from '../native-chat/prompt-history/prompt-history'
import { useLaunchPromptHistory } from '../native-chat/prompt-history/use-launch-prompt-history'
import { getNativeChatAgentProfile } from '../../../../shared/native-chat/input/commands/native-chat-agent-profiles'
import type { SessionOptionsSurface } from '../../../../shared/native-chat/input/native-chat-session-options'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'

const NO_OPTIONS_SURFACE: SessionOptionsSurface = {
  getSnapshot: () => [],
  setOption: async () => ({ snapshot: [] }),
  invokeAction: async () => ({ snapshot: [] }),
  subscribe: () => () => {}
}
const NO_COMMAND_CAUSES = {
  working: false,
  prompt: false,
  background: false,
  sending: false,
  retry: false
} as const

/** One prompt per agent and workspace owner, kept while the panel closes and reopens. */
export function agentLaunchPromptScopeKey(entry: AgentPickerEntry): string {
  return nativeChatLaunchPromptDraftScopeKey(
    entry.worktreeId ?? '',
    entry.agent,
    entry.rows[0]?.executionHostId ?? 'local'
  )
}

/** The chat composer as a launch's first prompt: sending it is the launch, so nothing reaches a session. */
export function AgentLaunchPromptComposer({
  entry,
  composerRef,
  disabled,
  onLaunch
}: {
  entry: AgentPickerEntry
  composerRef: Ref<NativeChatComposerHandle>
  disabled?: boolean
  onLaunch: (prompt: string) => boolean | void | Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const scopeKey = agentLaunchPromptScopeKey(entry)
  const { worktreeId } = entry
  const executionHostId = entry.rows[0]?.executionHostId
  const localComposerRef = useRef<NativeChatComposerHandle | null>(null)
  const attachComposerRef = useComposedRefs(composerRef, localComposerRef)
  const focusEditor = useCallback(() => {
    localComposerRef.current?.focus()
  }, [])
  const runtimeEnvironmentId = useAppStore((state) =>
    runtimeEnvironmentIdOrLocalUnlessTwin(state, worktreeId)
  )
  const sentTo = useAppStore((state) => {
    if (!worktreeId) {
      return entry.label
    }
    const worktree = findWorktreeById(state, worktreeId, executionHostId)
    const repo = worktree ? state.repos.find((candidate) => candidate.id === worktree.repoId) : null
    return repo?.displayName ?? worktree?.displayName ?? entry.label
  })
  const history = useLaunchPromptHistory(scopeKey, Boolean(disabled), focusEditor)
  const { composerError, reportComposerError } = useNativeChatComposerError(NO_COMMAND_CAUSES)
  const transport = useMemo(
    (): NativeChatStructuredComposerTransport => ({
      capturePresentation: () => () => true,
      // Commands go to the agent in its first prompt, as typed.
      dispatchCommand: async () => ({ handled: false, accepted: false, error: null }),
      send: (text, _attachments, request) => {
        const submitted = readNativeChatComposerDraft(scopeKey)
        // Launches carry text only; name the exact selected files instead of losing skill identity.
        const skills = request?.skills ?? []
        const prompt = skills.length
          ? `${text}\n\nUse these selected skill files:\n${skills
              .map(({ name, path }) => `${name}: ${formatNativeChatFileReference(path)}`)
              .join('\n')}`
          : text
        rememberSentPrompt(scopeKey, submitted, sentTo)
        const result = onLaunch(prompt)
        return result instanceof Promise ? result : result !== false
      },
      optionsSurface: NO_OPTIONS_SURFACE,
      optionSnapshot: [],
      // A launch carries text: an attached image goes by its path, as for agents without image input.
      acceptsImages: false,
      ...(worktreeId ? { worktreeId } : {}),
      onError: reportComposerError,
      runtime: runtimeEnvironmentId ? 'remote' : 'local',
      sessionId: scopeKey,
      runtimeEnvironmentId,
      // A paired server holds no session for this prompt to upload a file into yet.
      ...(runtimeEnvironmentId ? { sessionPending: true } : {})
    }),
    [onLaunch, reportComposerError, runtimeEnvironmentId, scopeKey, sentTo, worktreeId]
  )
  const notices = useMemo(
    (): NativeChatComposerNotice[] =>
      composerError ? [{ key: 'composer-error', kind: 'error', ...composerError }] : [],
    [composerError]
  )
  const launchPrompt = useMemo(
    () => ({
      onEmptySubmit: () => {
        const submitted = readNativeChatComposerDraft(scopeKey)
        const result = onLaunch('')
        if (result instanceof Promise) {
          return result.then((accepted) => {
            if (accepted !== false) {
              clearNativeChatComposerDraftIfUnchanged(scopeKey, submitted)
            }
          })
        }
        if (result !== false) {
          clearNativeChatComposerDraftIfUnchanged(scopeKey, submitted)
        }
        return undefined
      },
      placeholder: getNativeChatAgentProfile(entry.agent)
        ? t('agentPicker.promptPlaceholder', 'Add a prompt (optional): / for skills, @ for files')
        : t('agentPicker.promptPlaceholderFilesOnly', 'Add a prompt (optional): @ for files')
    }),
    [entry.agent, onLaunch, scopeKey, t]
  )
  return (
    <div
      className={cn('relative', history.visible && '[&_[data-native-chat-prompt-editor]]:pr-9')}
      onKeyDownCapture={history.onKeyDownCapture}
    >
      <NativeChatComposer
        ref={attachComposerRef}
        terminalTabId={scopeKey}
        paneKey={scopeKey}
        draftScopeKey={scopeKey}
        targetPtyId={null}
        agent={entry.agent}
        canSend={!disabled}
        structuredTransport={transport}
        notices={notices}
        launchPrompt={launchPrompt}
      />
      {history.button}
    </div>
  )
}
