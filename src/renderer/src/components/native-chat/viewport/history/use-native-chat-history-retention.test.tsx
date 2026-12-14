// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useNativeChatHistoryRetention } from './use-native-chat-history-retention'

afterEach(() => {
  cleanup()
})

describe('useNativeChatHistoryRetention', () => {
  it('parks loaded history when the pane unmounts while browsing', () => {
    const release = vi.fn()
    const retainHistory = vi.fn(() => release)
    const trimHistory = vi.fn()
    const root = { current: document.createElement('div') }
    const { result, unmount } = renderHook(() =>
      useNativeChatHistoryRetention({
        retainHistory,
        trimHistory,
        root,
        sourceKey: 'session-1'
      })
    )

    act(() => result.current.leaveEnd())
    unmount()

    expect(retainHistory).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledWith(true)
    expect(trimHistory).not.toHaveBeenCalled()
  })

  it('releases and trims when returning to the newest reply', () => {
    const release = vi.fn()
    const retainHistory = vi.fn(() => release)
    const trimHistory = vi.fn()
    const root = { current: document.createElement('div') }
    const { result } = renderHook(() =>
      useNativeChatHistoryRetention({
        retainHistory,
        trimHistory,
        root,
        sourceKey: 'session-2'
      })
    )

    act(() => {
      result.current.leaveEnd()
      result.current.returnToEnd()
    })

    expect(release).toHaveBeenCalledWith()
    expect(trimHistory).toHaveBeenCalledTimes(1)
  })
})
