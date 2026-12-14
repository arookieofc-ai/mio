import { describe, expect, it } from 'vitest'
import { isPassiveWorkspaceUpdate } from './wsl-move-scope-guard'

describe('unread raises while a WSL project moves', () => {
  it('treats an unread raise as an edit, while activity and read clears stay passive', () => {
    expect(isPassiveWorkspaceUpdate({ isUnread: true, lastActivityAt: 1 })).toBe(false)
    expect(isPassiveWorkspaceUpdate({ isUnread: true })).toBe(false)
    expect(isPassiveWorkspaceUpdate({ lastActivityAt: 1 })).toBe(true)
    expect(isPassiveWorkspaceUpdate({ isUnread: false, lastActivityAt: 1 })).toBe(true)
  })
})
