// @vitest-environment happy-dom

import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearDraftMemoryForTests } from '../../drafts/native-chat-composer-draft-memory'
import {
  readNativeChatComposerDraft,
  updateNativeChatComposerDraft
} from '../../drafts/native-chat-composer-draft-store'
import { useStructuredAgentSessionThreadGoal } from '../../session/goals/use-structured-agent-session-thread-goal'
import type { StructuredAgentSessionMutate } from '../../session/structured/writes/use-structured-agent-session-mutate'
import { useNativeChatComposerKeyDown } from '../editor/use-native-chat-composer-keydown'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import { useNativeChatComposerSubmit } from './use-native-chat-composer-submit'
import { useNativeChatStructuredComposerSend } from './use-native-chat-structured-composer-send'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function makeTransport(
  overrides: Partial<NativeChatStructuredComposerTransport> = {}
): NativeChatStructuredComposerTransport {
  return {
    capturePresentation: () => () => true,
    send: () => true,
    dispatchCommand: async () => ({ handled: false, accepted: false, error: null }),
    optionsSurface: {
      getSnapshot: () => [],
      subscribe: () => () => {},
      setOption: async () => ({ snapshot: [] }),
      invokeAction: async () => ({ snapshot: [] })
    },
    optionSnapshot: [],
    onError: () => {},
    runtime: 'local',
    sessionId: 'session-1',
    runtimeEnvironmentId: null,
    ...overrides
  }
}

afterEach(() => {
  cleanup()
  clearDraftMemoryForTests()
  vi.restoreAllMocks()
})

describe('composer submit concurrency invariants', () => {
  it('sends a thread goal at most once across rapid Enter presses until the RPC settles', async () => {
    const scope = 'session:goal-concurrency'
    updateNativeChatComposerDraft(
      scope,
      { text: 'Speed up codebase 100x', images: [] },
      'immediate'
    )

    const firstGoalRpc = deferred<{ change: 'set' } | null>()
    const secondGoalRpc = deferred<{ change: 'set' } | null>()
    const rpcCalls: unknown[] = []
    const mutate: StructuredAgentSessionMutate = async <T,>(
      ...args: Parameters<StructuredAgentSessionMutate>
    ): Promise<T | null> => {
      rpcCalls.push(args)
      const value = await (rpcCalls.length === 1 ? firstGoalRpc.promise : secondGoalRpc.promise)
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: useStructuredAgentSessionThreadGoal only calls mutate for agentSession.threadGoal where T is AgentSessionThreadGoalResult.
      return value as T | null
    }

    const { result, rerender } = renderHook(
      ({ draft }: { draft: string }) => {
        const threadGoal = useStructuredAgentSessionThreadGoal({
          journalItems: [],
          support: { current: null },
          reported: undefined,
          mutate,
          send: () => true,
          agent: 'codex'
        })
        const transport = makeTransport({
          threadGoal: threadGoal
            ? { setObjective: (objective) => threadGoal.change({ kind: 'set', objective }) }
            : undefined
        })
        const sendStructured = useNativeChatStructuredComposerSend({
          agent: 'codex',
          draftScopeKey: scope,
          imageAttachments: [],
          structuredTransport: transport,
          isComposing: () => false,
          clearSkillOrigin: () => {},
          setDraft: (value) => updateNativeChatComposerDraft(scope, { text: value }, 'immediate'),
          setCaret: () => {}
        })
        return useNativeChatComposerSubmit({
          agent: 'codex',
          draftScopeKey: scope,
          draft,
          caret: draft.length,
          textareaRef: { current: null },
          imageAttachments: [],
          disabled: false,
          structuredTransport: transport,
          sendPty: () => {},
          sendStructured,
          setDraft: (value) => updateNativeChatComposerDraft(scope, { text: value }, 'immediate'),
          setCaret: () => {}
        })
      },
      { initialProps: { draft: '/goal' } }
    )

    // Enter goal mode with bare /goal, then type the objective.
    act(() => {
      updateNativeChatComposerDraft(scope, { text: '/goal', images: [] }, 'immediate')
      result.current.send()
    })
    act(() => {
      updateNativeChatComposerDraft(
        scope,
        { text: 'Speed up codebase 100x', images: [] },
        'immediate'
      )
    })
    rerender({ draft: 'Speed up codebase 100x' })
    expect(result.current.goalMode.active).toBe(true)

    // Rapid Enter burst while the first goal RPC is stuck in flight.
    act(() => {
      result.current.send()
      result.current.send()
      result.current.send()
      result.current.send()
    })
    expect(rpcCalls).toHaveLength(1)
    expect(result.current.submitting).toBe(true)

    // First attempt refused: draft stays and a retry after settlement is allowed.
    await act(async () => {
      firstGoalRpc.resolve(null)
      await Promise.resolve()
    })
    expect(result.current.submitting).toBe(false)
    expect(readNativeChatComposerDraft(scope).text).toBe('Speed up codebase 100x')

    act(() => {
      result.current.send()
      result.current.send()
    })
    expect(rpcCalls).toHaveLength(2)

    // Second attempt accepted: clears draft store; a stale-closure send before React re-renders is ignored.
    await act(async () => {
      secondGoalRpc.resolve({ change: 'set' })
      await Promise.resolve()
    })
    expect(readNativeChatComposerDraft(scope).text).toBe('')
    act(() => {
      result.current.send()
    })
    expect(rpcCalls).toHaveLength(2)
  })

  it('sends a structured message at most once across rapid presses before dispatch settles or React re-renders', async () => {
    const scope = 'session:structured-concurrency'
    updateNativeChatComposerDraft(scope, { text: 'hello world', images: [] }, 'immediate')

    const pendingSend = deferred<boolean>()
    const sentTexts: string[] = []
    const transport = makeTransport({
      send: (text) => {
        sentTexts.push(text)
        return pendingSend.promise
      }
    })

    const { result } = renderHook(
      ({ draft }: { draft: string }) => {
        const sendStructured = useNativeChatStructuredComposerSend({
          agent: 'codex',
          draftScopeKey: scope,
          imageAttachments: [],
          structuredTransport: transport,
          isComposing: () => false,
          clearSkillOrigin: () => {},
          setDraft: (value) => updateNativeChatComposerDraft(scope, { text: value }, 'immediate'),
          setCaret: () => {}
        })
        return useNativeChatComposerSubmit({
          agent: 'codex',
          draftScopeKey: scope,
          draft,
          caret: draft.length,
          textareaRef: { current: null },
          imageAttachments: [],
          disabled: false,
          structuredTransport: transport,
          sendPty: () => {},
          sendStructured,
          setDraft: (value) => updateNativeChatComposerDraft(scope, { text: value }, 'immediate'),
          setCaret: () => {}
        })
      },
      { initialProps: { draft: 'hello world' } }
    )

    act(() => {
      result.current.send()
      result.current.send()
      result.current.send()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(sentTexts).toEqual(['hello world'])
    expect(readNativeChatComposerDraft(scope).text).toBe('')

    await act(async () => {
      pendingSend.resolve(true)
      await Promise.resolve()
    })
    // Even after the promise settles, a stale closure (draft still 'hello world') must not resend an already-cleared draft.
    act(() => {
      result.current.send()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(sentTexts).toEqual(['hello world'])
  })

  it('ignores key-repeat Enter events when holding Enter down', async () => {
    const scope = 'session:repeat-enter-concurrency'
    updateNativeChatComposerDraft(scope, { text: 'hello', images: [] }, 'immediate')
    const sentTexts: string[] = []
    const transport = makeTransport({
      send: (text) => {
        sentTexts.push(text)
        return true
      }
    })

    function Composer() {
      const sendStructured = useNativeChatStructuredComposerSend({
        agent: 'codex',
        draftScopeKey: scope,
        imageAttachments: [],
        structuredTransport: transport,
        isComposing: () => false,
        clearSkillOrigin: () => {},
        setDraft: (value) => updateNativeChatComposerDraft(scope, { text: value }, 'immediate'),
        setCaret: () => {}
      })
      const submission = useNativeChatComposerSubmit({
        agent: 'codex',
        draftScopeKey: scope,
        draft: 'hello',
        caret: 5,
        textareaRef: { current: null },
        imageAttachments: [],
        disabled: false,
        structuredTransport: transport,
        sendPty: () => {},
        sendStructured,
        setDraft: (value) => updateNativeChatComposerDraft(scope, { text: value }, 'immediate'),
        setCaret: () => {}
      })
      const onKeyDown = useNativeChatComposerKeyDown({
        autocomplete: { mode: 'none' },
        mentionFiles: { files: [], loading: false, failed: false },
        completeMention: () => {},
        activeSuggestion: 0,
        draft: 'hello',
        isComposing: () => false,
        completePickerItem: () => {},
        dispatchPickerCommand: () => {},
        dismissPicker: () => {},
        interrupt: undefined,
        send: submission.send,
        setActiveSuggestion: () => {},
        setDraft: () => {},
        setCaret: () => {}
      })
      return <textarea aria-label="Message" onKeyDown={onKeyDown} />
    }

    render(<Composer />)
    const composer = screen.getByRole('textbox', { name: 'Message' })
    const repeatBefore = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: true,
      bubbles: true,
      cancelable: true
    })
    const press = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: false,
      bubbles: true,
      cancelable: true
    })
    const repeatAfter = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: true,
      bubbles: true,
      cancelable: true
    })

    act(() => {
      composer.dispatchEvent(repeatBefore)
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(repeatBefore.defaultPrevented).toBe(true)
    expect(sentTexts).toEqual([])

    act(() => {
      composer.dispatchEvent(press)
      composer.dispatchEvent(repeatAfter)
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(press.defaultPrevented).toBe(true)
    expect(repeatAfter.defaultPrevented).toBe(true)
    expect(sentTexts).toEqual(['hello'])
  })
})
