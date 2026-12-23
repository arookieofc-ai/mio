import { NativeChatComposerDraftNotSavedIcon } from '../../drafts/NativeChatComposerDraftNotSavedIcon'
import { NativeChatRoomContext } from '../../native-chat-room-context'
import { memo, useContext } from 'react'
import { ArrowUp, CircleStop, CornerDownRight, ListEnd, Save, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { getNativeChatSendShortcutLabel } from '@/lib/keyboard/native-chat-send-shortcut-label'
import { useAppStore } from '@/store'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { NativeChatComposerControlProps } from '../../native-chat-composer-field-props'
import { nativeChatSendShortcut } from '../../../../../../shared/native-chat/input/composer/native-chat-send-shortcut'
import { NativeChatComposerPlanChip, useNativeChatPlanMode } from './NativeChatComposerPlanChip'
import {
  NativeChatComposerToolbar,
  type NativeChatComposerControl
} from './NativeChatComposerToolbar'
import { NativeChatSessionOptionPickers } from '../../session/options/controls/NativeChatSessionOptionPickers'
import { NativeChatComposerPermissionPicker } from '../../session/options/controls/NativeChatPermissionModePicker'
import { NativeChatComposerGoalChip } from './NativeChatComposerGoalChip'
import { NativeChatComposerPrimaryButton } from './NativeChatComposerPrimaryButton'
import { NativeChatAttachButton } from './NativeChatAttachButton'
import { NativeChatDictationButton } from './NativeChatDictationButton'
import { NativeChatContextUsageRing } from '../../usage/NativeChatContextUsageRing'
import { NativeChatPromptLibraryPopover } from '../prompt-library/NativeChatPromptLibraryPopover'
import { NativeChatAccountPicker } from '../../session/options/controls/NativeChatAccountPicker'
import { useNativeChatAccountPickerState } from '../../session/options/controls/native-chat-account-picker-context'

export type NativeChatComposerActionsProps = NativeChatComposerControlProps & {
  promptLibraryDisabled?: boolean
  /** Inserts assembled prompt text at the draft's caret; false when the draft cannot take it now. */
  onInsertPromptTemplate?: (text: string) => boolean
  sendDisabled: boolean
  /** Storage refused this draft; it is held in memory only. */
  draftNotSaved?: boolean
  focusComposer?: () => void
  /** Present while the composer is in goal mode; the chip calls it to leave. */
  onExitGoalMode?: () => void
  /** A launch prompt: Attach and dictation are its only controls; launching is the panel's. */
  launchPrompt?: boolean
}

// Memoized: typing re-renders the composer per keystroke, and these controls rarely change with it.
export const NativeChatComposerActions = memo(function NativeChatComposerActions({
  editSession,
  attachDisabled,
  promptLibraryDisabled = false,
  onInsertPromptTemplate,
  dictationDisabled,
  sendDisabled,
  sendBlockedReason,
  draftNotSaved,
  isWorking,
  hasDraft = false,
  alternateSend,
  isStopping = false,
  isDictating,
  isDictationHoldMode,
  onAttach,
  onDictationToggle,
  onDictationHoldStart,
  onDictationHoldEnd,
  onSend,
  steerPreview = null,
  steerInterrupts = false,
  onSteerPreview,
  onStop,
  sessionOptionsSurface,
  sessionOptionsSnapshot,
  sessionOptionsPickerRequest,
  onExitGoalMode,
  contextUsage,
  focusComposer,
  agent,
  launchPrompt = false
}: NativeChatComposerActionsProps): React.JSX.Element {
  const t = useTranslate()
  useUiLanguageRevision()
  const accountPicker = useNativeChatAccountPickerState()
  const sendShortcut = useAppStore((s) => nativeChatSendShortcut(s.settings))
  const room = useContext(NativeChatRoomContext)
  const roomReplies = room?.replies
  const mode = useNativeChatPlanMode({
    surface: sessionOptionsSurface,
    snapshot: sessionOptionsSnapshot,
    focusComposer
  })
  // Like Enter, a typed draft sends while the agent works; Esc still stops.
  const stops = isWorking && !hasDraft
  const handleCriticalAction = (event: React.MouseEvent<HTMLButtonElement>): void => {
    // Ignore a double-click’s second press after Send becomes Stop so it cannot cancel the newly started turn.
    if (event.detail > 1) {
      return
    }
    if (stops) {
      onStop?.()
    } else {
      onSend()
    }
  }
  const sendReason = stops ? null : (sendBlockedReason ?? null)
  const alternateShortcut = getNativeChatSendShortcutLabel(sendShortcut, 'alternate')
  const alternateHint =
    !stops && alternateSend
      ? alternateSend === 'steer'
        ? steerInterrupts
          ? t(
              'components.native-chat.composer.alternateInterruptHint',
              '{{shortcut}} to interrupt & send',
              { shortcut: alternateShortcut }
            )
          : t('components.native-chat.composer.alternateSteerHint', '{{shortcut}} to steer', {
              shortcut: alternateShortcut
            })
        : t('components.native-chat.composer.alternateQueueHint', '{{shortcut}} to queue', {
            shortcut: alternateShortcut
          })
      : null
  // Enter sending is what people expect; only the other choice needs saying.
  const plainHint =
    sendShortcut === 'mod-enter' && !stops && !editSession
      ? t('components.native-chat.composer.sendShortcutHint', '{{shortcut}} to send', {
          shortcut: getNativeChatSendShortcutLabel(sendShortcut)
        })
      : null
  const sendHint = sendReason ?? ([plainHint, alternateHint].filter(Boolean).join(' · ') || null)
  const interruptsPreview =
    steerInterrupts && isWorking && (steerPreview === 'steer' || steerPreview === 'steer-queued')
  const steerPreviewLabel =
    steerPreview === 'queue'
      ? t('components.native-chat.composer.previewQueue', 'Queue')
      : interruptsPreview
        ? t('components.native-chat.queuedMessages.interrupt', 'Interrupt & send')
        : steerPreview === 'steer'
          ? t('components.native-chat.composer.previewSteer', 'Steer')
          : t('components.native-chat.composer.previewSteerQueued', 'Steer queued')
  const sendButton = editSession ? (
    <Button
      type="button"
      size="sm"
      aria-label={t('components.native-chat.queuedMessages.save', 'Save')}
      className="group-data-[terminal=true]/toolbar:size-8 pointer-coarse:group-data-[terminal=true]/toolbar:size-10"
      disabled={sendDisabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={handleCriticalAction}
    >
      <span data-composer-primary-label>
        {t('components.native-chat.queuedMessages.save', 'Save')}
      </span>
      <span data-composer-primary-icon aria-hidden="true" className="hidden">
        <Save className="size-4" />
      </span>
    </Button>
  ) : (
    <NativeChatComposerPrimaryButton
      data-native-chat-critical-action={stops ? 'stop' : undefined}
      focusComposer={focusComposer}
      aria-label={
        stops
          ? isStopping
            ? t('components.native-chat.status.stopping', 'Stopping…')
            : t('components.native-chat.stop', 'Stop the agent')
          : (sendReason ?? t('components.native-chat.composer.send', 'Send'))
      }
      disabled={sendDisabled || (stops && isStopping)}
      onClick={handleCriticalAction}
      variant={stops ? 'secondary' : 'default'}
    >
      {stops ? <Square className="size-3.5 fill-current" /> : <ArrowUp className="size-4" />}
    </NativeChatComposerPrimaryButton>
  )

  const attach = <NativeChatAttachButton disabled={attachDisabled} onAttach={onAttach} />
  const promptLibrary = onInsertPromptTemplate ? (
    <NativeChatPromptLibraryPopover
      disabled={promptLibraryDisabled}
      onInsert={onInsertPromptTemplate}
      focusComposer={focusComposer}
    />
  ) : null
  const dictation = (
    <NativeChatDictationButton
      disabled={dictationDisabled}
      isDictating={isDictating}
      isHoldMode={isDictationHoldMode}
      onToggle={onDictationToggle}
      onHoldStart={onDictationHoldStart}
      onHoldEnd={onDictationHoldEnd}
    />
  )
  if (launchPrompt) {
    return (
      <div className="flex w-full items-center justify-between text-muted-foreground">
        {attach}
        {dictation}
      </div>
    )
  }

  const left: NativeChatComposerControl[] = [
    { id: 'attach', priority: 6, content: attach },
    // Gives way before Attach and the agent controls, and lands in More with its own popover.
    ...(promptLibrary ? [{ id: 'prompts', priority: 3, content: promptLibrary }] : []),
    ...(roomReplies ? [{ id: 'room-replies', priority: 6, content: roomReplies }] : []),
    {
      id: 'permissions',
      priority: 5,
      content: (
        <NativeChatComposerPermissionPicker
          surface={sessionOptionsSurface}
          snapshot={sessionOptionsSnapshot}
          {...(agent ? { agent } : {})}
        />
      )
    },
    ...(mode
      ? [
          {
            id: 'plan',
            priority: 4,
            content: <NativeChatComposerPlanChip control={mode} />,
            overflow: (close: () => void) => (
              <NativeChatComposerPlanChip control={mode} onExit={close} />
            )
          }
        ]
      : []),
    ...(onExitGoalMode
      ? [
          {
            id: 'goal',
            priority: 4,
            content: <NativeChatComposerGoalChip onExit={onExitGoalMode} />,
            overflow: (close: () => void) => (
              <NativeChatComposerGoalChip
                onExit={() => {
                  onExitGoalMode()
                  close()
                }}
              />
            )
          }
        ]
      : [])
  ]
  const right: NativeChatComposerControl[] = [
    ...(accountPicker && !editSession
      ? [{ id: 'account', content: <NativeChatAccountPicker state={accountPicker} /> }]
      : []),
    {
      id: 'model',
      content: (
        <NativeChatSessionOptionPickers
          surface={sessionOptionsSurface}
          snapshot={sessionOptionsSnapshot}
          isWorking={isWorking}
          pickerRequest={sessionOptionsPickerRequest}
          focusComposer={focusComposer}
        />
      )
    },
    ...(contextUsage || room?.holdsContextUsage
      ? [
          {
            id: 'context',
            // A room's ring holds its place: folding it away would move it, or leave an empty menu.
            priority: room?.holdsContextUsage ? undefined : 0,
            content: contextUsage ? (
              <NativeChatContextUsageRing usage={contextUsage} />
            ) : (
              <span aria-hidden className="size-7 pointer-coarse:size-11" />
            )
          }
        ]
      : []),
    { id: 'dictation', priority: 2, content: dictation },
    ...(draftNotSaved
      ? [{ id: 'draft', priority: 1, content: <NativeChatComposerDraftNotSavedIcon shown /> }]
      : []),
    ...(editSession
      ? [
          {
            id: 'cancel',
            priority: 3,
            content: (
              <Button type="button" variant="ghost" size="sm" onClick={editSession.cancel}>
                {t('common.cancel', 'Cancel')}
              </Button>
            )
          }
        ]
      : [])
  ]
  return (
    <NativeChatComposerToolbar
      left={left}
      focusComposer={focusComposer}
      right={right}
      primary={
        steerPreview && !editSession && (steerPreview === 'steer-queued' || !sendDisabled) ? (
          <NativeChatComposerPrimaryButton
            data-native-chat-steer-preview={steerPreview}
            aria-label={steerPreviewLabel}
            onClick={(event) => {
              // As Send: the action can change between a double-click's presses (Steer, then Steer queued).
              if (event.detail <= 1) {
                onSteerPreview?.()
              }
            }}
          >
            {steerPreview === 'queue' ? (
              <ListEnd className="size-4" />
            ) : interruptsPreview ? (
              <CircleStop className="size-4" />
            ) : (
              <CornerDownRight className="size-4" />
            )}
          </NativeChatComposerPrimaryButton>
        ) : sendHint ? (
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button gets no pointer events, so the wrapper carries the hover. */}
              <span className="inline-flex">{sendButton}</span>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {sendHint}
            </TooltipContent>
          </Tooltip>
        ) : (
          sendButton
        )
      }
    />
  )
})
