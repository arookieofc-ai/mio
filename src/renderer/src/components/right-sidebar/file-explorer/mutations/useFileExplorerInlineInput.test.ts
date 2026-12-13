// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { useAppStore } from '@/store'
import { basename } from '@/lib/path'
import {
  initialContentForNewFile,
  NEW_IPYNB_CONTENT
} from '../../../../../../shared/editor/notebooks/new-ipynb-content'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../../shared/workspace/identity/floating-workspace-id'
import { createFileExplorerRowProjection } from '../tree/file-explorer-row-projection'
import type { InlineInput } from './file-explorer-inline-input-row'
import {
  clearFileExplorerUndoHistory,
  fileExplorerHasRedo,
  fileExplorerHasUndo,
  undoFileExplorer
} from './fileExplorerUndoRedo'
import { useFileExplorerInlineInput } from './useFileExplorerInlineInput'

afterEach(() => {
  clearFileExplorerUndoHistory()
  useAppStore.setState(useAppStore.getInitialState(), true)
  vi.unstubAllGlobals()
})

function renderInlineInput(): {
  files: Map<string, string>
  dirs: Set<string>
  create: (type: 'file' | 'folder', name: string) => Promise<void>
} {
  const files = new Map<string, string>()
  const dirs = new Set<string>()
  const isInside = (path: string, dir: string): boolean => path.startsWith(`${dir}/`)
  vi.stubGlobal('api', {
    fs: {
      createFile: async ({ filePath }: { filePath: string }) => {
        files.set(filePath, initialContentForNewFile(basename(filePath)))
      },
      createDir: async ({ dirPath }: { dirPath: string }) => {
        dirs.add(dirPath)
      },
      stat: async ({ filePath }: { filePath: string }) => {
        if (dirs.has(filePath)) {
          return { size: 0, isDirectory: true, mtime: 0 }
        }
        if (!files.has(filePath)) {
          throw new Error(`ENOENT: no such file or directory, stat '${filePath}'`)
        }
        return {
          size: new TextEncoder().encode(files.get(filePath) ?? '').byteLength,
          isDirectory: false,
          mtime: 0
        }
      },
      readFile: async ({ filePath }: { filePath: string }) => {
        if (!files.has(filePath)) {
          throw new Error(`ENOENT: no such file or directory, open '${filePath}'`)
        }
        return { content: files.get(filePath), isBinary: false }
      },
      readDir: async ({ dirPath }: { dirPath: string }) =>
        [...files.keys()].filter((path) => isInside(path, dirPath)).map((path) => ({ path })),
      deletePath: async ({ targetPath }: { targetPath: string }) => {
        for (const path of files.keys()) {
          if (path === targetPath || isInside(path, targetPath)) {
            files.delete(path)
          }
        }
        dirs.delete(targetPath)
      }
    }
  })
  const { result } = renderHook(
    () => {
      const [inlineInput, setInlineInput] = useState<InlineInput | null>(null)
      return useFileExplorerInlineInput({
        activeWorktreeId: FLOATING_TERMINAL_WORKTREE_ID,
        inlineInput,
        setInlineInput,
        worktreePath: '/repo',
        expanded: new Set(),
        rowProjection: createFileExplorerRowProjection([]),
        scrollRef: { current: null },
        refreshDir: async () => {}
      })
    },
    { wrapper: ConfirmationDialogProvider }
  )
  const create = async (type: 'file' | 'folder', name: string): Promise<void> => {
    act(() => result.current.startNew(type, '/repo', 0))
    await act(async () => result.current.handleInlineSubmit(name))
    await vi.waitFor(() => expect(fileExplorerHasUndo()).toBe(true))
  }
  return { files, dirs, create }
}

it('undoes a New File or New Folder only while it is still empty', async () => {
  const { files, dirs, create } = renderInlineInput()

  await create('folder', 'docs')
  files.set('/repo/docs/plan.md', 'notes')
  await create('file', 'notes.md')
  files.set('/repo/notes.md', 'typed text')

  await expect(undoFileExplorer()).rejects.toThrow()
  await expect(undoFileExplorer()).rejects.toThrow()
  expect(files.get('/repo/notes.md')).toBe('typed text')
  expect(files.get('/repo/docs/plan.md')).toBe('notes')
  expect(dirs.has('/repo/docs')).toBe(true)

  await create('file', 'empty.png')
  await undoFileExplorer()
  expect(files.has('/repo/empty.png')).toBe(false)

  await create('file', 'now-a-folder')
  files.delete('/repo/now-a-folder')
  dirs.add('/repo/now-a-folder')
  await expect(undoFileExplorer()).rejects.toThrow()
  expect(dirs.has('/repo/now-a-folder')).toBe(true)
})

it('keeps a New File whose open tab holds an unsaved draft', async () => {
  const { files, create } = renderInlineInput()

  await create('file', 'clean.md')
  await undoFileExplorer()
  expect(files.has('/repo/clean.md')).toBe(false)

  await create('file', 'draft.md')
  const draftTab = useAppStore.getState().openFiles.find((f) => f.filePath === '/repo/draft.md')
  useAppStore.getState().markFileDirty(draftTab?.id ?? '', true)

  await expect(undoFileExplorer()).rejects.toThrow(
    "'draft.md' has content added after it was created, so Undo kept it."
  )
  expect(files.get('/repo/draft.md')).toBe('')
})

it('undoes a New File already deleted outside the explorer and keeps Redo', async () => {
  const { files, create } = renderInlineInput()

  await create('file', 'gone.md')
  files.delete('/repo/gone.md')

  await expect(undoFileExplorer()).resolves.toBe(true)
  expect(fileExplorerHasRedo()).toBe(true)
})

it.each([
  { held: 'its template', content: NEW_IPYNB_CONTENT },
  { held: 'nothing, as before notebooks got a template', content: '' }
])('undoes a New File of a notebook that holds $held', async ({ content }) => {
  const { files, create } = renderInlineInput()

  await create('file', 'x.ipynb')
  files.set('/repo/x.ipynb', content)
  await undoFileExplorer()
  expect(files.has('/repo/x.ipynb')).toBe(false)
})

it.each([
  { file: 'x.ipynb', edit: (template: string) => template.replace('cell-1', 'cell-2') },
  { file: 'notes.txt', edit: () => NEW_IPYNB_CONTENT }
])(
  'keeps a New File of $file whose content differs from what the create wrote',
  async ({ file, edit }) => {
    const { files, create } = renderInlineInput()
    const path = `/repo/${file}`

    await create('file', file)
    files.set(path, edit(files.get(path) ?? ''))

    await expect(undoFileExplorer()).rejects.toThrow(
      `'${file}' has content added after it was created, so Undo kept it.`
    )
    expect(files.has(path)).toBe(true)
  }
)
