// What the item view does to its comment box from outside it: focus it, type or put words in it, or
// put a held answer back in it with its images and skills.
import { useImperativeHandle, useLayoutEffect, type Ref, type RefObject } from 'react'
import type { BotItemHeldAnswer } from '../../../../../shared/bots/bot-item-held-answers'
import type { NativeChatComposerInput } from '../../native-chat/composer/editor/native-chat-composer-input'
import type { NativeChatComposerHandle } from '../../native-chat/composer/native-chat-composer-types'
import { insertNativeChatComposerDraftText } from '../../native-chat/drafts/native-chat-composer-draft-insertion'
import { readNativeChatComposerDraft } from '../../native-chat/drafts/native-chat-composer-draft-store'
import { registerDictationComposerTarget } from '../../dictation/dictation-composer-registry'
import { composerQuoteTarget } from '../../native-chat/selection-quotes/NativeChatSelectionQuote'
import type { BotItemReplyMark } from './BotItemReplyingTo'
import { returnBotItemHeldAnswer } from './bot-item-held-answers'

export type BotItemCommentBoxHandle = ReturnType<typeof composerQuoteTarget> & {
  focus: () => void
  /** Focus the box with the caret after its text, as when coming back to a draft. */
  focusEnd: () => void
  /** Focus the box and type `text` at its caret. */
  type: (text: string) => void
  /** Put `text` in the box in place of its words, to add to before sending; `plain`: as a comment
   *  of its own, with "Replying to" hidden; else as the answer, naming the question. */
  fill: (text: string, plain?: boolean) => void
  /** Put a held answer back after the box's words, its images and skills too, as chat hands back a
   *  message it didn't send; `plain` as for `fill`. True once the box's draft is saved. */
  restore: (answer: BotItemHeldAnswer, plain?: boolean) => boolean
  /** Focus the box to answer the waiting question in your own words: it glows once, naming it. */
  answer: () => void
}

/** The box's handle; returns its caret-to-end, which a click in its padding uses too. */
export function useBotItemCommentBoxHandle(
  ref: Ref<BotItemCommentBoxHandle> | undefined,
  {
    scopeKey,
    box,
    input,
    composer,
    reply,
    setDraft,
    isComposing
  }: {
    scopeKey: string
    box: RefObject<HTMLDivElement | null>
    /** The editor's input, read when a handle method runs. */
    input: () => NativeChatComposerInput | null
    composer: RefObject<NativeChatComposerHandle | null>
    reply: BotItemReplyMark
    setDraft: (next: string) => void
    isComposing: () => boolean
  }
): () => void {
  useLayoutEffect(() => {
    const element = box.current
    if (!element) {
      return
    }
    return registerDictationComposerTarget(
      element,
      (text) => {
        const focused = element.ownerDocument.activeElement
        const focusedElsewhere =
          !!focused && focused !== element.ownerDocument.body && !element.contains(focused)
        if (
          element.isConnected &&
          !focusedElsewhere &&
          !isComposing() &&
          composer.current?.insertTypedText(text, { dictated: true })
        ) {
          return true
        }
        insertNativeChatComposerDraftText(scopeKey, text, { draftOnly: true, dictated: true })
        return true
      },
      scopeKey
    )
  }, [box, composer, isComposing, scopeKey])
  const caretToEnd = (): void => {
    const node = input()
    node?.focus()
    node?.setSelectionRange(node.value.length, node.value.length)
  }
  // Shows `text` at once, ahead of the store's next render; `plain` hides "Replying to".
  const show = (text: string, plain: boolean | undefined): void => {
    const mark = plain ? reply.hide : reply.show
    mark()
    const node = input()
    if (node) {
      node.value = text
    }
    caretToEnd()
  }
  useImperativeHandle(ref, () => ({
    focus: () => input()?.focus(),
    focusEnd: caretToEnd,
    ...composerQuoteTarget(composer),
    type: (typed) => void composer.current?.insertTypedText(typed),
    answer: () => {
      reply.show()
      composer.current?.focus({ caretAtEnd: true, glow: true })
    },
    fill: (text, plain) => {
      setDraft(`${text} `)
      show(`${text} `, plain)
    },
    restore: (answer, plain) => {
      const saved = returnBotItemHeldAnswer(scopeKey, answer)
      // The editor takes the store's draft whole, its image and skill pills too.
      show(readNativeChatComposerDraft(scopeKey).text, plain)
      return saved
    }
  }))
  return caretToEnd
}
