import { deferredRpc } from '../../transport/rpc/rpc-operation'
import {
  rpcResultVariant,
  rpcResultVariants
} from '../../transport/rpc/rpc-operation-result-reader'
import {
  fileTabBinaryDiffSchema,
  fileTabImageSchema,
  fileTabTextDiffSchema,
  fileTabTextSchema,
  type MobileFileTabDiff
} from './file-tab-doc-reply-schema'

// Throw refusals into the tab’s error document; the preview screen instead renders refusals as body copy.
// Tabs publish ready fields unguarded, so their readers are stricter than preview normalizers; malformed replies reach readFileTab’s existing catch.

// Unknown diff kind strings follow the existing non-text branch; text arms require their own members.
export const fileTabDiffRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.file-tab-diff',
  method: 'git.diff',
  read: rpcResultVariants<'file-tab-text-diff' | 'file-tab-binary-diff', MobileFileTabDiff>([
    rpcResultVariant('file-tab-text-diff', fileTabTextDiffSchema),
    rpcResultVariant('file-tab-binary-diff', fileTabBinaryDiffSchema)
  ])
})

export const fileTabTextRead = deferredRpc.requireResultOrThrowMessage({
  name: 'files.file-tab-text',
  method: 'files.read',
  read: rpcResultVariant('file-tab-text', fileTabTextSchema)
})

export const fileTabImageRead = deferredRpc.requireResultOrThrowMessage({
  name: 'files.file-tab-image',
  method: 'files.readPreview',
  read: rpcResultVariant('file-tab-image', fileTabImageSchema)
})

export type MobileFileTabDocRpcSender = Parameters<typeof fileTabTextRead.request>[0]
