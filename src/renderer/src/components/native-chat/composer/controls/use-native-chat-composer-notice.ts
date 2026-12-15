import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { hiddenCharacterRemovalNotice } from '../../../../../../shared/text/prompt-hidden-characters'
import {
  clearNativeChatHiddenCharacters,
  useNativeChatHiddenCharacters
} from './native-chat-hidden-characters'
import type {
  NativeChatComposerNotice,
  NativeChatComposerNoticeContent
} from './native-chat-composer-notice'
import type { NativeChatComposerErrorDetail } from './native-chat-composer-error-detail'
import type { NativeChatStructuredComposerTransport } from '../submit/native-chat-structured-composer-transport'
import type { StructuredConversationCommandCauses } from '../../session/structured/writes/structured-conversation-command-send'

type ComposerErrorLine = NativeChatComposerNoticeContent &
  Pick<NativeChatComposerErrorDetail, 'refusedWhile'>

/** Says what hidden characters left text added to this draft, until dismissed or the draft empties. */
function useHiddenCharactersNotice(
  scopeKey: string | undefined,
  draft: string
): NativeChatComposerNotice | null {
  const removal = useNativeChatHiddenCharacters(scopeKey)
  const t = useTranslate()
  // A draft that held text and is now empty was sent or cleared; one still loading never held any.
  const heldText = useRef(false)
  // Only a mounted composer shows it, so it goes when the composer does.
  useEffect(() => {
    heldText.current = false
    return () => {
      if (scopeKey) {
        clearNativeChatHiddenCharacters(scopeKey)
      }
    }
  }, [scopeKey])
  useEffect(() => {
    if (draft !== '') {
      heldText.current = true
    } else if (heldText.current && scopeKey) {
      heldText.current = false
      clearNativeChatHiddenCharacters(scopeKey)
    }
  }, [draft, scopeKey])
  return useMemo(
    () =>
      removal && scopeKey
        ? {
            key: 'hidden-characters',
            kind: 'hidden-characters',
            text: hiddenCharacterRemovalNotice(removal, t),
            onDismiss: () => clearNativeChatHiddenCharacters(scopeKey)
          }
        : null,
    [removal, scopeKey, t]
  )
}

/** The composer's own paste and attachment notice, after the chat's notices and the input hold. */
export function useNativeChatComposerNotice(
  chatNotices?: readonly NativeChatComposerNotice[],
  holdNotice?: NativeChatComposerNotice | null,
  scopeKey?: string,
  draft = ''
): {
  notices: readonly NativeChatComposerNotice[]
  setNotice: (text: string | null, errorText?: string) => void
} {
  const [notice, setNoticeContent] = useState<NativeChatComposerNoticeContent | null>(null)
  const setNotice = useCallback(
    (text: string | null, errorText?: string) =>
      setNoticeContent(text === null ? null : { text, ...(errorText ? { errorText } : {}) }),
    []
  )
  const hiddenCharactersNotice = useHiddenCharactersNotice(scopeKey, draft)
  // A paste refused for the reason a live row already gives leaves with that row.
  const echoed =
    notice !== null &&
    [...(chatNotices ?? []), holdNotice].some((line) => line?.text === notice.text)
  useEffect(() => {
    if (echoed) {
      setNotice(null)
    }
  }, [echoed, setNotice])
  const notices = useMemo(
    () => [
      ...(chatNotices ?? []),
      ...(holdNotice ? [holdNotice] : []),
      ...(hiddenCharactersNotice ? [hiddenCharactersNotice] : []),
      ...(notice && !echoed
        ? [
            {
              key: 'composer-attachment',
              kind: 'attachment' as const,
              ...notice,
              onDismiss: () => setNotice(null)
            }
          ]
        : [])
    ],
    [chatNotices, holdNotice, hiddenCharactersNotice, notice, echoed, setNotice]
  )
  return { notices, setNotice }
}

/** Retain send/command errors until dismissed or replaced; drop refusals when their visible blocking cause ends. */
export function useNativeChatComposerError(
  causes: StructuredConversationCommandCauses,
  /** A live row's text: an error in its words adds no second line to outlive that row. */
  liveNoticeText?: string
): {
  composerError: (NativeChatComposerNoticeContent & { onDismiss: () => void }) | null
  reportComposerError: NativeChatStructuredComposerTransport['onError']
} {
  const [line, setLine] = useState<ComposerErrorLine | null>(null)
  const reportComposerError = useCallback<NativeChatStructuredComposerTransport['onError']>(
    (text, detail) =>
      setLine(
        text === null
          ? null
          : {
              text,
              ...(detail?.errorText ? { errorText: detail.errorText } : {}),
              ...(detail?.refusedWhile ? { refusedWhile: detail.refusedWhile } : {})
            }
      ),
    []
  )
  const shown =
    line !== null &&
    line.text !== liveNoticeText &&
    (!line.refusedWhile || causes[line.refusedWhile])
      ? line
      : null
  // Dropped, not hidden: the cause coming back later is not what this refusal was about.
  if (line !== null && shown === null) {
    setLine(null)
  }
  const composerError = useMemo(
    () =>
      shown
        ? {
            text: shown.text,
            ...(shown.errorText ? { errorText: shown.errorText } : {}),
            onDismiss: () => setLine(null)
          }
        : null,
    [shown]
  )
  return { composerError, reportComposerError }
}
