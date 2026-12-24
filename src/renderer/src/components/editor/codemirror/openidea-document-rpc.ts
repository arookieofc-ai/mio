import type {
  OpenIdeaDocumentOperation,
  OpenIdeaDocumentResult
} from '../../../../../shared/rpc-contract/editor/openidea-document'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { OpenIdeaRoute } from './openidea-editor-route'
import { currentLanguageServiceMode } from './language-service-activity'

export type OpenIdeaDocumentRoute = Pick<
  OpenIdeaRoute,
  'target' | 'worktree' | 'relativePath' | 'pairingRevision'
>

export function sendOpenIdeaDocument(
  route: OpenIdeaDocumentRoute,
  operation: OpenIdeaDocumentOperation,
  signal?: AbortSignal
) {
  return callRuntimeRpc<OpenIdeaDocumentResult>(
    route.target,
    'editor.document',
    {
      worktree: route.worktree,
      relativePath: route.relativePath,
      mode: currentLanguageServiceMode(),
      operation
    },
    {
      wake: false,
      signal,
      expectedEnvironmentPairingRevision: route.pairingRevision,
      timeoutMs:
        operation.kind === 'callHierarchy' ||
        operation.kind === 'inspectCalls' ||
        operation.kind === 'typeHierarchy' ||
        operation.kind === 'inspectTypes' ||
        operation.kind === 'prepareChangeSignature' ||
        operation.kind === 'previewChangeSignature' ||
        operation.kind === 'previewReplace'
          ? 120_000
          : undefined
    }
  )
}
