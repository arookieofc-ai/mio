import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getRelativePathInsideWorktree,
  withSshMutationExpectation
} from '@/runtime/files/runtime-file-routing'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { assertRemoteWriteFitsOneRequest } from '@/runtime/files/mutations/runtime-file-mutation-client'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import {
  editorBufferIdOfView,
  editorBufferSiblingViewIds
} from '@/store/slices/editor/buffers/editor-buffer-views'
import type { EditorFormatResult } from '../../../../../../shared/editor/formatting/editor-formatter'
import type {
  OpenIdeaSaveTextAction,
  OpenIdeaSaveTextResult
} from '../../../../../../shared/rpc-contract/editor/openidea-save-text'
import { toLf } from '../../../../../../shared/editor/saving/editor-end-of-line'
import {
  stripByteOrderMark,
  withByteOrderMarkOf
} from '../../../../../../shared/text/byte-order-mark'
import type { AppStoreApi } from '../queue/editor-save-queue-contract'
import type { EditorSaveTrigger } from '../queue/editor-save-disk-precondition'
import { hasEditorBytesDraft } from '../bytes/editor-bytes-documents'
import { adoptEditorSaveText } from './editor-save-text-transform'
import { synchronizeEditorSaveDocument } from './editor-save-document-sync'

export function editorSaveSourceActions(
  store: AppStoreApi,
  file: OpenFile,
  context: RuntimeFileOperationArgs,
  trigger: EditorSaveTrigger,
  text: string,
  assertCurrent: () => void
): Promise<string> | null {
  const worktreeId = context.worktreeId
  const root = context.worktreePath
  const settings = store.getState().settings
  const format = settings?.editorFormatOnSave === true
  const organize =
    settings?.editorOrganizeImportsOnSave === true &&
    (trigger === 'user' || trigger === 'before-run')
  if (
    (!format && !organize) ||
    trigger === 'restart' ||
    hasEditorBytesDraft(file.id) ||
    !worktreeId ||
    !root
  ) {
    return null
  }
  const relativePath = getRelativePathInsideWorktree(root, file.filePath)
  if (relativePath === null) {
    return null
  }
  const recordId = editorBufferIdOfView(store.getState(), file.id)

  const worktree = toRuntimeWorktreeSelector(worktreeId)
  const callOptions = {
    timeoutMs: 15_000,
    expectedEnvironmentPairingRevision: context.expectedEnvironmentPairingRevision,
    beforeSend: assertCurrent
  }
  const canUseIde =
    !context.connectionId &&
    (!context.expectedExecutionHostId || context.expectedExecutionHostId === 'local') &&
    !file.externalSshTargetId &&
    file.mode === 'edit'

  async function runIdeAction(action: OpenIdeaSaveTextAction, content: string): Promise<string> {
    if (!canUseIde || content.length > 1_000_000) {
      return content
    }
    try {
      if (context.target.kind === 'environment') {
        assertRemoteWriteFitsOneRequest(content)
      }
      const source = toLf(content)
      if (action === 'organizeImports') {
        assertCurrent()
        await synchronizeEditorSaveDocument(
          editorBufferSiblingViewIds(store.getState(), file.id),
          source
        )
      }
      assertCurrent()
      const result = await callRuntimeRpc<OpenIdeaSaveTextResult>(
        context.target,
        'editor.saveTextAction',
        { worktree, relativePath, expectedRoot: root, text: source, action },
        { ...callOptions, wake: false }
      )
      assertCurrent()
      if (result.kind === 'textEdits' && result.edits.length > 0) {
        const { applyDraftTextEdits } = await import('../../codemirror/openidea-text-edits')
        assertCurrent()
        const edited = applyDraftTextEdits(content, result.edits)
        return action === 'format' && content.trim() && !edited.trim() ? content : edited
      }
    } catch {
      // Language support and project trust vary by host. Saving still uses the current text.
      assertCurrent()
    }
    return content
  }

  async function formatOnHost(content: string) {
    let result: EditorFormatResult
    try {
      if (context.target.kind === 'environment') {
        assertRemoteWriteFitsOneRequest(content)
      }
      result = await callRuntimeRpc<EditorFormatResult>(
        context.target,
        'files.formatText',
        withSshMutationExpectation(context, {
          worktree,
          relativePath,
          content
        }),
        callOptions
      )
    } catch (error) {
      assertCurrent()
      toast.error(
        translate(
          'components.editor.formatOnSave.failed',
          'Could not format {{file}}. Saving without formatting: {{reason}}',
          {
            file: file.relativePath,
            reason: error instanceof Error ? error.message : String(error)
          }
        ),
        { id: `format-on-save:${file.id}` }
      )
      return content
    }
    assertCurrent()
    if (result.kind === 'formatted') {
      return result.text
    }
    return result.reason === 'unconfigured' ? runIdeAction('format', content) : content
  }

  if (!format && !canUseIde) {
    return null
  }
  return (async () => {
    const body = stripByteOrderMark(text)
    const organized = organize ? await runIdeAction('organizeImports', body) : body
    const result = format ? await formatOnHost(organized) : organized
    return adoptEditorSaveText(
      store,
      recordId,
      text,
      withByteOrderMarkOf(text, result),
      assertCurrent
    )
  })()
}
