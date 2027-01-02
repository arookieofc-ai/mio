import { workspaceMethod } from '../method-by-permission'
import { LinkPreviewGetParams } from '../../../../../shared/rpc-contract/link-preview/link-preview-params'
import { getLinkPreview } from '../../../../link-preview/link-preview'

export const LINK_PREVIEW_METHODS = [
  workspaceMethod('linkPreview.get', LinkPreviewGetParams, async (params) =>
    getLinkPreview({ url: params.url })
  )
]
