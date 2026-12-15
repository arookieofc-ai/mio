import { afterEach, expect, it, vi } from 'vitest'
import { mayShareEditorBackingFile } from './editor-file-ids'
import type { OpenFile } from '../types/open-file'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('treats equivalent Windows path spellings as shared backing files without collapsing POSIX or cross-host paths', () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
  const makeFile = (overrides: Partial<OpenFile> & { filePath: string }): OpenFile => ({
    id: overrides.filePath,
    relativePath: overrides.filePath,
    worktreeId: 'wt-1',
    language: 'markdown',
    isDirty: false,
    mode: 'edit',
    ...overrides
  })

  expect(
    mayShareEditorBackingFile(
      makeFile({ filePath: 'C:\\tmp\\untitled.md' }),
      makeFile({ filePath: 'c:/tmp/untitled.md', worktreeId: 'wt-2' })
    )
  ).toBe(true)
  expect(
    mayShareEditorBackingFile(
      makeFile({ filePath: '//SERVER/share/untitled.md' }),
      makeFile({ filePath: '//server/share/untitled.md', worktreeId: 'wt-2' })
    )
  ).toBe(true)
  expect(
    mayShareEditorBackingFile(
      makeFile({ filePath: '/posix/a\\b.md' }),
      makeFile({ filePath: '/posix/a/b.md', worktreeId: 'wt-2' })
    )
  ).toBe(false)
  expect(
    mayShareEditorBackingFile(
      makeFile({ filePath: 'C:\\tmp\\untitled.md' }),
      makeFile({ filePath: 'C:/tmp/untitled.md', externalSshTargetId: 'ssh-win' })
    )
  ).toBe(true)
  expect(
    mayShareEditorBackingFile(
      makeFile({ filePath: 'C:\\tmp\\untitled.md', externalSshTargetId: 'ssh-a' }),
      makeFile({ filePath: 'C:/tmp/untitled.md', externalSshTargetId: 'ssh-b' })
    )
  ).toBe(false)
})
