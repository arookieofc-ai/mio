import type { ReactNode, Ref } from 'react'
import type { AutomationChatRowFrameDisplay } from '../../../../../shared/automations/automation-chat-row'
import { NativeChatEventRow } from '../messages/events/NativeChatEventRow'
import {
  NATIVE_CHAT_INLINE_NAME,
  NATIVE_CHAT_ROW_SHARE
} from '../messages/events/native-chat-inline-chip'
import { NativeChatAutomationMark } from './NativeChatAutomationMark'
import { TextTooltip } from '@/components/ui/tooltip'

/** An opened row's section heading, and its muted lines. */
export const ROW_HEADING = 'mt-2.5 mb-0.5 text-xs font-normal text-muted-foreground first:mt-0'
export const ROW_NOTE = 'text-xs text-muted-foreground'

/** Every automation row in a chat, as a status row: its trigger's mark, "<lead> · <name> · <status>"
 *  (or "<lead> <name>" for a verb such as Couldn't start), then its details when opened. */
export function NativeChatAutomationRowFrame(
  props: AutomationChatRowFrameDisplay<ReactNode> & {
    open: boolean
    onToggle: () => void
    toggleRef?: Ref<HTMLButtonElement>
    clampDetails?: boolean
    children: ReactNode
  }
): React.JSX.Element {
  const { lead, name, status, leadIsVerb = false, failed = false } = props
  const after = status ? [status] : []
  const label = leadIsVerb
    ? [`${lead} ${name}`, ...after].join(' · ')
    : [lead, name, ...after].join(' · ')
  return (
    <NativeChatEventRow
      icon={<NativeChatAutomationMark mark={props.mark} />}
      badge={failed ? 'failed' : null}
      label={label}
      action={props.action}
      timestamp={props.timestamp}
      open={props.open}
      onOpenChange={props.onToggle}
      buttonRef={props.toggleRef}
      clampDetails={props.clampDetails}
      details={props.children}
    >
      <span className="flex min-w-0 items-center">
        <span className="shrink-0 whitespace-pre">
          {lead}
          {leadIsVerb ? ' ' : ' · '}
        </span>
        <TextTooltip text={name}>
          <span className={NATIVE_CHAT_INLINE_NAME}>{name}</span>
        </TextTooltip>
        {status ? (
          <span className={`${NATIVE_CHAT_ROW_SHARE} whitespace-pre`}>{` · ${status}`}</span>
        ) : null}
      </span>
    </NativeChatEventRow>
  )
}
