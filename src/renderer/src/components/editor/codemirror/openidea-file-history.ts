import { isolateHistory } from '@codemirror/commands'
import { Transaction, type Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { translate as t } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { EditorFileHistoryRequest } from '@/store/code-intelligence/code-intelligence-types'
import { toLf } from '../../../../../shared/editor/saving/editor-end-of-line'
import { stripByteOrderMark } from '../../../../../shared/text/byte-order-mark'
import type {
  OpenIdeaFileHistoryOperation,
  OpenIdeaFileHistoryResult
} from '../../../../../shared/rpc-contract/editor/openidea-file-history'
import type { CodeIntelBundleContext } from './codemirror-code-intel-bundle'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'

export function prepareFileHistoryRequest(
  document: OpenIdeaEditorDocument,
  view: EditorView,
  doc: Text,
  context: CodeIntelBundleContext
): EditorFileHistoryRequest {
  const currentText = doc.toString()
  return {
    viewId: context.viewId,
    fileId: context.fileId,
    filePath: context.filePath,
    language: context.language,
    currentText,
    async load() {
      const route = await document.routeFor(doc)
      if (!route || route === 'legacy') {
        throw new Error(
          t('ideDocument.unavailable', 'The IDE service is unavailable for this file.')
        )
      }
      if (!route.fileHistoryProtocol) {
        throw new Error(
          t('ideDocument.host', 'Update the IDE runtime on this workspace host to use this action.')
        )
      }
      const send = (operation: OpenIdeaFileHistoryOperation) =>
        callRuntimeRpc<OpenIdeaFileHistoryResult>(
          route.target,
          'editor.fileHistory',
          { worktree: route.worktree, relativePath: route.relativePath, operation },
          { wake: false, expectedEnvironmentPairingRevision: route.pairingRevision }
        )
      const listed = await send({ kind: 'list' })
      if (listed.kind !== 'list') {
        throw new Error('The workspace host did not return a revision list.')
      }
      return {
        relativePath: route.relativePath,
        revisions: listed.revisions,
        async read(revision) {
          const result = await send({ kind: 'read', revision })
          if (result.kind !== 'read') {
            throw new Error('The workspace host did not return the selected revision.')
          }
          return toLf(stripByteOrderMark(result.text))
        },
        restore: context.readOnly
          ? undefined
          : async (text) => {
              if (
                JSON.stringify(await document.routeFor(doc)) !== JSON.stringify(route) ||
                view.state.doc !== doc ||
                view.state.readOnly ||
                !view.dom.isConnected
              ) {
                throw new Error(
                  t(
                    'ideDocument.changed',
                    'The document or its host changed. Run the action again.'
                  )
                )
              }
              view.dispatch({
                changes: { from: 0, to: doc.length, insert: text },
                annotations: [
                  isolateHistory.of('full'),
                  Transaction.userEvent.of('input.historyRestore')
                ]
              })
            }
      }
    }
  }
}
