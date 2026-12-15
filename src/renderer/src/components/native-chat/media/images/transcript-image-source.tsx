import { Image as ImageIcon } from 'lucide-react'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import {
  getLocalImageCacheKey,
  useLocalImageSrc
} from '../../../editor/document-images/useLocalImageSrc'
import type { RuntimeFileOperationArgs } from '../../../../runtime/files/runtime-file-client-types'
import { chatImageAccess } from '../../../../lib/files/access/local-file-access'
import { classifyRemoteImageRefBlock } from '../../../../../../shared/native-chat/media/remote-chat-image-url'
import { isNativeChatStagedFileInScope } from '../../drafts/native-chat-draft-attachment-staging'
import { TextTooltip } from '@/components/ui/tooltip'

export type ImageRef = Extract<NativeChatBlock, { type: 'image-ref' }>

// Roles do not prove who chose an auto-loaded path; main must validate local images by real file type.
export const TRANSCRIPT_IMAGE_ACCESS = chatImageAccess()

export const LOCAL_STAGED_IMAGE_CONTEXT: RuntimeFileOperationArgs = {
  target: { kind: 'local' },
  worktreeId: null,
  worktreePath: null
}

export function isStagedTranscriptImage(
  block: ImageRef | undefined,
  stagedPaths: ReadonlySet<string> | string | null | undefined
): boolean {
  if (!stagedPaths || !block?.path || block.url?.trim()) {
    return false
  }
  return typeof stagedPaths === 'string'
    ? isNativeChatStagedFileInScope(stagedPaths, block.path)
    : stagedPaths.has(block.path)
}

export function renderableImageSource(source: string | undefined): boolean {
  return Boolean(source && /^(?:https?|data|blob):/i.test(source))
}

export function transcriptImageIdentity(
  block: ImageRef,
  runtimeContext: RuntimeFileOperationArgs | null | undefined
): string {
  const remote = classifyRemoteImageRefBlock(block)
  const source = remote ? remote.url : block.url?.trim() || block.path
  const filePath = block.path ?? source ?? ''
  if (renderableImageSource(source)) {
    return `external\0${source ?? ''}`
  }
  return `${source ?? ''}\0${filePath}\0${
    runtimeContext === null
      ? 'unresolved'
      : runtimeContext === undefined
        ? 'pending'
        : getLocalImageCacheKey(source ?? '', runtimeContext.connectionId, runtimeContext)
  }`
}

/** One image's bytes while `active`, read from its owner (a URL loads as itself). */
export function useTranscriptImageSrc(
  block: ImageRef | undefined,
  runtimeContext: RuntimeFileOperationArgs | null | undefined,
  active: boolean
): { source: string | undefined; displaySrc: string | undefined; external: boolean } {
  const remote = classifyRemoteImageRefBlock(block)
  const source = remote ? remote.url : block?.url?.trim() || block?.path
  const filePath = block?.path ?? source ?? ''
  const external = renderableImageSource(source)
  const localSrc = useLocalImageSrc(
    active && !external && runtimeContext !== undefined ? source : undefined,
    filePath,
    runtimeContext?.connectionId,
    runtimeContext,
    TRANSCRIPT_IMAGE_ACCESS
  )
  return { source, displaySrc: external && active ? source : localSrc, external }
}

export function ImageLabelChip({ label }: { label: string }): React.JSX.Element {
  return (
    <TextTooltip text={label}>
      <div className="flex max-w-full items-center gap-1.5 rounded-md border border-border bg-chat-canvas px-2 py-1 text-xs text-chat-foreground-faint">
        <ImageIcon className="size-3.5 shrink-0" />
        <span className="truncate">{label}</span>
      </div>
    </TextTooltip>
  )
}
