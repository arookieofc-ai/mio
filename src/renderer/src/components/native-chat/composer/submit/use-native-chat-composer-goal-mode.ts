import { useCallback, useMemo, type RefObject } from 'react'
import { translate } from '@/i18n/i18n'
import { agentSessionInteractionCommand } from '../../../../../../shared/agent-session/options/permissions/agent-session-interaction-mode'
import {
  structuredAgentSessionGoalObjective,
  structuredAgentSessionModePickDraft,
  structuredAgentSessionPickEntersGoalMode
} from '../../../../../../shared/agent-session/view/structured-agent-session-goal-mode'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { NativeChatPickerItem } from '../../../../../../shared/native-chat/input/composer/native-chat-picker-items'
import { mayHoldAgentReferences } from '../../../../../../shared/orchestration/mailbox/orchestration-agent-reference'
import type { NativeChatComposerImageAttachment } from '../../attachments/chips/native-chat-image-attachment'
import {
  clearNativeChatComposerDraftIfUnchanged,
  readNativeChatComposerDraft
} from '../../drafts/native-chat-composer-draft-store'
import { useNativeChatViewState } from '../../pane/ownership/native-chat-view-memory'
import { runSessionOptionSurfaceCall } from '../../session/options/controls/native-chat-session-option-surface-call'
import {
  writeNativeChatComposerText,
  type NativeChatComposerInput
} from '../editor/native-chat-composer-input'
import { serializeNativeChatAgentReferences } from '../pickers/native-chat-agent-reference-send'
import type { NativeChatComposerSendIntent } from './native-chat-composer-send-intent'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import type { NativeChatStructuredComposerSend } from './use-native-chat-structured-composer-send'

export type NativeChatComposerGoalMode = {
  /** True while the draft is an objective rather than a message. */
  active: boolean
  exit: () => void
  /** Mode commands apply immediately instead of becoming draft text. */
  interceptPick: <TItem extends NativeChatPickerItem>(
    pick: (item: TItem) => void
  ) => (item: TItem) => void
}

export type NativeChatComposerSubmissionInput = {
  agent?: AgentType
  caret: number
  draft: string
  draftScopeKey: string
  imageAttachments: readonly NativeChatComposerImageAttachment[]
  sendStructured: NativeChatStructuredComposerSend
  setCaret: (caret: number) => void
  setDraft: (value: string) => void
  structuredTransport?: NativeChatStructuredComposerTransport
  textareaRef: RefObject<NativeChatComposerInput | null>
}

/** Goal-mode state, picker interception, and objective submission for the chat composer. */
export function useNativeChatComposerGoalMode(
  args: NativeChatComposerSubmissionInput & {
    readSubmitting: () => boolean
    trackSubmit: (promise: Promise<unknown>) => void
  }
): {
  goalMode: NativeChatComposerGoalMode
  enterGoalMode: () => void
  setGoal: (intent?: NativeChatComposerSendIntent) => void
} {
  const {
    agent,
    caret,
    draft,
    draftScopeKey,
    imageAttachments,
    readSubmitting,
    sendStructured,
    setCaret,
    setDraft,
    structuredTransport,
    textareaRef,
    trackSubmit
  } = args
  const threadGoal = structuredTransport?.threadGoal
  // Goal entry is part of the draft: it survives the chat view being released.
  const [entered, setEntered] = useNativeChatViewState(`goal-entry:${draftScopeKey}`, false)
  const active = entered && structuredTransport !== undefined

  const interceptPick = useCallback(
    <TItem extends NativeChatPickerItem>(pick: (item: TItem) => void) =>
      (item: TItem) => {
        const mode =
          item.kind === 'command' && item.mioOwned
            ? agentSessionInteractionCommand(agent ?? '', item.token)
            : null
        const modePick =
          mode !== null &&
          structuredTransport?.optionSnapshot.some((entry) => entry.id === 'interactionMode')
        if (
          !structuredTransport ||
          (!modePick && !structuredAgentSessionPickEntersGoalMode(item, threadGoal !== undefined))
        ) {
          pick(item)
          return
        }
        const input = textareaRef.current
        const next = structuredAgentSessionModePickDraft(
          input?.value ?? draft,
          input?.selectionStart ?? caret,
          item
        )
        if (!next) {
          return
        }
        if (modePick && mode !== null) {
          if (!structuredTransport.optionsSurface.admits?.('interactionMode', mode)) {
            input?.focus()
            return
          }
          runSessionOptionSurfaceCall(
            mode,
            () => undefined,
            () => structuredTransport.optionsSurface.setOption('interactionMode', mode)
          )
        }
        setDraft(next.draft)
        if (input) {
          writeNativeChatComposerText(input, next.draft, next.caret)
        }
        setCaret(next.caret)
        if (!modePick) {
          setEntered(true)
        }
      },
    [
      agent,
      caret,
      draft,
      setCaret,
      setDraft,
      setEntered,
      structuredTransport,
      textareaRef,
      threadGoal
    ]
  )

  // Native goals keep the ordinary sender's paste admission and clearing; host goals clear only an unchanged draft.
  const setGoal = useCallback(
    (intent?: NativeChatComposerSendIntent) => {
      if (readSubmitting()) {
        return
      }
      const submitted = readNativeChatComposerDraft(draftScopeKey)
      // A host goal is one line; a provider /goal is sent as a message, so its notes keep their own lines.
      const objective = structuredAgentSessionGoalObjective(
        threadGoal || mayHoldAgentReferences(draft)
          ? serializeNativeChatAgentReferences(
              draft,
              submitted.document,
              submitted.pastedTextFiles,
              threadGoal ? 'goal' : 'message'
            )
          : draft
      )
      if (!structuredTransport || objective === '') {
        return
      }
      if (imageAttachments.length > 0) {
        structuredTransport.onError(
          translate(
            'components.native-chat.goal.attachmentsUnsupported',
            'Remove attachments before setting a goal.'
          )
        )
        return
      }
      if (!threadGoal) {
        trackSubmit(
          sendStructured(`/goal ${objective}`, [], intent).then((accepted) => {
            // Goal entry belongs to the draft, not the view: clear it even if the view was released meanwhile.
            if (accepted && readNativeChatComposerDraft(draftScopeKey).text === '') {
              setEntered(false)
            }
          })
        )
        return
      }
      structuredTransport.onSubmitted?.()
      const isCurrent = structuredTransport.capturePresentation()
      trackSubmit(
        threadGoal.setObjective(objective).then((accepted) => {
          if (!accepted || !clearNativeChatComposerDraftIfUnchanged(draftScopeKey, submitted)) {
            return
          }
          setEntered(false)
          if (isCurrent()) {
            structuredTransport.onError(null)
            setCaret(0)
          }
        })
      )
    },
    [
      draft,
      draftScopeKey,
      imageAttachments.length,
      readSubmitting,
      sendStructured,
      setCaret,
      setEntered,
      structuredTransport,
      threadGoal,
      trackSubmit
    ]
  )

  const enterGoalMode = useCallback(() => setEntered(true), [setEntered])
  const exit = useCallback(() => setEntered(false), [setEntered])
  const goalMode = useMemo(() => ({ active, exit, interceptPick }), [active, exit, interceptPick])
  return { goalMode, enterGoalMode, setGoal }
}
