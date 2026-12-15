import { useState } from 'react'
import type { RuntimeFileOperationArgs } from '../../../../runtime/files/runtime-file-client-types'
import { useNativeChatStagedScopePaths } from '../../drafts/native-chat-draft-attachment-staging'
import {
  isStagedTranscriptImage,
  LOCAL_STAGED_IMAGE_CONTEXT,
  type ImageRef
} from './transcript-image-source'

/** A staged image reads from the attaching device until its draft releases it, then shows nothing. */
export function useStagedImageContexts(
  images: readonly ImageRef[],
  runtimeContext: RuntimeFileOperationArgs | null | undefined,
  stagedScope?: string | null
): (block: ImageRef | undefined) => RuntimeFileOperationArgs | null | undefined {
  const stagedPaths = useNativeChatStagedScopePaths(stagedScope)
  const [seenStaged] = useState(() => new Set<string>())
  for (const block of images) {
    if (isStagedTranscriptImage(block, stagedPaths) && block.path) {
      seenStaged.add(block.path)
    }
  }
  return (block) => {
    if (isStagedTranscriptImage(block, stagedPaths)) {
      return LOCAL_STAGED_IMAGE_CONTEXT
    }
    if (stagedScope && block?.path && !block.url?.trim() && seenStaged.has(block.path)) {
      return null
    }
    return runtimeContext
  }
}
