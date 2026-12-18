import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { useCallback, type RefObject } from 'react'
import { useNativeChatViewGuard } from '../../pane/ownership/native-chat-view-memory'
import type { NativeChatComposerSendIntent } from './native-chat-composer-send-intent'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import type { NativeChatStructuredComposerSend } from './use-native-chat-structured-composer-send'
import type { NativeChatComposerImageAttachment } from '../../attachments/chips/native-chat-image-attachment'
import { nativeChatImagesHoldSend } from '../../attachments/chips/native-chat-image-reattach'
import { readNativeChatComposerDraft } from '../../drafts/native-chat-composer-draft-store'
import {
  isBareStructuredAgentSessionGoalCommand,
  isStructuredAgentSessionHostCommand
} from '../../../../../../shared/agent-session/view/structured-agent-session-composer'
import { hasWorkflowMention } from '../editor/native-chat-workflow-reference'
import { promptHasInteractionModeSkill } from '../editor/native-chat-prompt-document'
import type { NativeChatResumeCommand } from '../pickers/use-native-chat-resume-command'
import type { NativeChatComposerInput } from '../editor/native-chat-composer-input'
import {
  admitNativeChatPastedText,
  resolveNativeChatPastedText
} from '../../paste/native-chat-composer-pasted-text-references'
import {
  useNativeChatComposerGoalMode,
  type NativeChatComposerGoalMode
} from './use-native-chat-composer-goal-mode'

export type { NativeChatComposerGoalMode } from './use-native-chat-composer-goal-mode'

/** Reuse goal entry for host controls and native commands, preserving each submission path. */
export function useNativeChatComposerSubmit(args: {
  consumeWorkflow?: (draft: string, blocked: boolean, images: boolean) => boolean
  workflowDisabled?: boolean
  structuredTransport?: NativeChatStructuredComposerTransport
  agent?: AgentType
  draftScopeKey: string
  draft: string
  caret: number
  textareaRef: RefObject<NativeChatComposerInput | null>
  imageAttachments: readonly NativeChatComposerImageAttachment[]
  disabled: boolean
  /** The draft names a bot chat that can't take it (or isn't checked yet): Enter keeps it. */
  held?: boolean
  /** An optional-prompt action still passes the shared paste and attachment admission. */
  submitEmpty?: () => void | Promise<unknown>
  sendPty: () => void
  sendStructured: NativeChatStructuredComposerSend
  /** Commands Mio owns, like `/resume`; `consume` true means the draft never reaches the agent. */
  mioCommands?: Pick<NativeChatResumeCommand, 'consume' | 'matchesDraft'>
  setDraft: (value: string) => void
  setCaret: (caret: number) => void
}): {
  send: (intent?: NativeChatComposerSendIntent) => void
  goalMode: NativeChatComposerGoalMode
  messageDelivery: boolean
  submitting: boolean
} {
  const { caret, disabled, draft, draftScopeKey, imageAttachments, sendPty, sendStructured } = args
  const { consumeWorkflow, workflowDisabled } = args
  const held = args.held === true
  const { agent, mioCommands, setCaret, setDraft, structuredTransport, submitEmpty, textareaRef } =
    args
  const threadGoal = structuredTransport?.threadGoal
  // One composer submission at a time: synchronous read blocks rapid Enter bursts before re-render.
  const [submitting, setSubmitting, readSubmitting] = useNativeChatViewGuard(
    `composer-submitting:${draftScopeKey}`,
    false
  )
  const trackSubmit = useCallback(
    (promise: Promise<unknown>) => {
      setSubmitting(true)
      void promise.finally(() => {
        setSubmitting(false)
      })
    },
    [setSubmitting]
  )
  const { goalMode, enterGoalMode, setGoal } = useNativeChatComposerGoalMode({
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
  })

  const workflowSelected =
    draft.includes('@') && hasWorkflowMention(readNativeChatComposerDraft(draftScopeKey).document)
  const send = useCallback(
    (intent?: NativeChatComposerSendIntent) => {
      if (readSubmitting()) {
        return
      }
      const currentDraft = readNativeChatComposerDraft(draftScopeKey)
      // A burst of Enters before React commits a clear must not resend the stale closure draft.
      if (
        (draft !== '' || imageAttachments.length > 0) &&
        currentDraft.text === '' &&
        currentDraft.images.length === 0
      ) {
        return
      }
      if (!workflowSelected && mioCommands?.consume(draft)) {
        return
      }
      if (held) {
        return
      }
      if (
        structuredTransport &&
        !admitNativeChatPastedText(draftScopeKey, draft, structuredTransport.onError)
      ) {
        return
      }
      if (nativeChatImagesHoldSend(imageAttachments)) {
        return
      }
      if (
        workflowSelected &&
        consumeWorkflow?.(
          draft,
          Boolean(goalMode.active || disabled || workflowDisabled),
          imageAttachments.length > 0
        )
      ) {
        return
      }
      if (threadGoal && structuredTransport && isBareStructuredAgentSessionGoalCommand(draft)) {
        // Bare /goal always enters goal mode; even there it must not become an objective.
        setDraft('')
        setCaret(0)
        enterGoalMode()
      } else if (goalMode.active) {
        if (!disabled) {
          setGoal(intent)
        }
      } else if (!structuredTransport) {
        sendPty()
      } else if (!disabled && draft.trim() === '' && imageAttachments.length === 0) {
        const result = submitEmpty?.()
        if (result instanceof Promise) {
          trackSubmit(result)
        }
      } else if (!disabled) {
        trackSubmit(
          intent
            ? sendStructured(draft, imageAttachments, intent)
            : sendStructured(draft, imageAttachments)
        )
      }
    },
    [
      goalMode.active,
      workflowSelected,
      consumeWorkflow,
      workflowDisabled,
      submitEmpty,
      mioCommands,
      disabled,
      draft,
      draftScopeKey,
      enterGoalMode,
      held,
      imageAttachments,
      readSubmitting,
      sendPty,
      sendStructured,
      setCaret,
      setDraft,
      setGoal,
      structuredTransport,
      threadGoal,
      trackSubmit
    ]
  )

  const commandText = structuredTransport
    ? resolveNativeChatPastedText(draftScopeKey, draft)
    : draft
  const messageDelivery =
    !workflowSelected &&
    !(goalMode.active && threadGoal !== undefined) &&
    !mioCommands?.matchesDraft(draft) &&
    !(
      structuredTransport &&
      !promptHasInteractionModeSkill(
        args.agent ?? '',
        commandText,
        readNativeChatComposerDraft(draftScopeKey).document
      ) &&
      isStructuredAgentSessionHostCommand(
        commandText,
        threadGoal !== undefined,
        args.agent,
        structuredTransport.optionSnapshot,
        structuredTransport.mcpPanel !== undefined,
        structuredTransport.sessionLoops !== undefined,
        structuredTransport
      )
    )
  return { send, goalMode, messageDelivery, submitting }
}
