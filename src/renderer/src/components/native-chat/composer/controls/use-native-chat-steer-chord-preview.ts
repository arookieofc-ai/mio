import { useEffect, useRef, useState, type RefObject } from 'react'
import { useAppStore } from '@/store'
import { nativeChatSendShortcut } from '../../../../../../shared/native-chat/input/composer/native-chat-send-shortcut'
import type { NativeChatFollowUpBehavior } from '../../../../../../shared/native-chat/input/composer/native-chat-follow-up-behavior'
import { createNativeChatSteerChordPreviewHook } from '../../../../../../shared/native-chat/input/composer/use-native-chat-steer-chord-preview'

import type { NativeChatComposerSendIntent } from '../submit/native-chat-composer-send-intent'
import { isMacPlatform } from '../../pane/routing/native-chat-shortcut'

const useSteerChordPreview = createNativeChatSteerChordPreviewHook({ useEffect, useRef, useState })

/** Desktop's chord: Cmd+Enter on a Mac, Ctrl+Enter elsewhere; with Alt too when that chord is the plain send. */
export function useNativeChatSteerChordPreview(
  root: RefObject<HTMLElement | null>,
  sendState: {
    alternateSend?: NativeChatFollowUpBehavior
    hasDraft: boolean
    chordSteersHead: boolean
  },
  steerHead: (() => boolean) | undefined,
  send: (intent?: NativeChatComposerSendIntent) => void,
  pickerOpen: boolean
) {
  const chordAlt = useAppStore((s) => nativeChatSendShortcut(s.settings)) === 'mod-enter'
  const chord = useSteerChordPreview(
    root,
    sendState,
    steerHead,
    () => send({ alternate: true }),
    pickerOpen,
    isMacPlatform() ? 'Meta' : 'Control',
    chordAlt
  )
  return {
    ...chord,
    keyBindings: {
      chordSteersHead: sendState.chordSteersHead,
      alternateSend: sendState.alternateSend,
      chordHold: chord.hold
    }
  }
}
