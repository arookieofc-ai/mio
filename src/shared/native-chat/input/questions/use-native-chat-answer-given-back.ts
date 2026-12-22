import type * as React from 'react'
import {
  nativeChatAnswerGivenBack,
  nativeChatAnswerQueued,
  type NativeChatAnswerOperation,
  type NativeChatAnswerSource
} from './native-chat-ask-answer'

/** Built with the caller's own React: desktop and the phone bundle each resolve a different copy. */
export function createNativeChatAnswerGivenBackHook({
  useEffect,
  useMemo
}: Pick<typeof React, 'useEffect' | 'useMemo'>) {
  return useNativeChatAnswerGivenBack

  function useNativeChatAnswerGivenBack<Operation extends NativeChatAnswerOperation>(
    [operation, setOperation]: readonly [
      Operation | null,
      (action: React.SetStateAction<Operation | null>) => void
    ],
    { submissions, queuedCards, working }: NativeChatAnswerSource
  ): boolean {
    const answerId = operation?.clientMessageId
    const answerQueued = useMemo(
      () => nativeChatAnswerQueued(answerId, queuedCards),
      [answerId, queuedCards]
    )
    const seenQueued = operation?.queued === true
    useEffect(() => {
      if (answerQueued && !seenQueued) {
        setOperation((active) =>
          active !== null && active.clientMessageId === answerId
            ? { ...active, queued: true }
            : active
        )
      }
    }, [answerId, answerQueued, seenQueued, setOperation])
    return useMemo(
      () => nativeChatAnswerGivenBack(operation, { submissions, queuedCards, working }),
      [operation, submissions, queuedCards, working]
    )
  }
}
