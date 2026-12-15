import { useContext, useEffect, useRef, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { cn } from '../../../../lib/class-names'
import { useTranslate } from '../../../../i18n/use-translate'
import { basename } from '../../../../lib/path'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { PanZoomImageDialog } from '../../../editor/document-images/PanZoomImageDialog'
import type { RuntimeFileOperationArgs } from '../../../../runtime/files/runtime-file-client-types'
import { copyableNativeChatImageSrc, keepPreviewOpenForChatMenu } from './native-chat-image-copy'
import { isNativeChatPastedImagePath } from '../../../../../../shared/native-chat/attachments/native-chat-image-label'
import { nativeChatImageLabel } from './native-chat-image-label'
import {
  NativeChatGalleryMessageContext,
  useNativeChatGalleryRecord,
  type NativeChatGalleryImage
} from './gallery/native-chat-image-gallery-context'
import { TextTooltip } from '@/components/ui/tooltip'
import {
  classifyRemoteImageRefBlock,
  isApprovedRemoteChatImageUrl
} from '../../../../../../shared/native-chat/media/remote-chat-image-url'
import {
  ImageLabelChip,
  LOCAL_STAGED_IMAGE_CONTEXT,
  renderableImageSource,
  TRANSCRIPT_IMAGE_ACCESS,
  transcriptImageIdentity,
  useTranscriptImageSrc,
  type ImageRef
} from './transcript-image-source'

import { NativeChatImageTile } from './NativeChatImageTile'
import { useIsNativeChatStagedFileInScope } from '../../drafts/native-chat-draft-attachment-staging'
import { useStagedImageContexts } from './native-chat-staged-image-context'

export { NativeChatImageTile }

/** The pan-and-zoom viewer over a message's images: previous and next step through them. */
export function NativeChatImageViewer({
  blocks,
  index,
  onIndexChange,
  runtimeContext,
  stagedScope
}: {
  blocks: readonly ImageRef[]
  /** The image shown; null when closed. */
  index: number | null
  onIndexChange: (index: number | null) => void
  runtimeContext: RuntimeFileOperationArgs | null | undefined
  stagedScope?: string | null
}): React.JSX.Element {
  const block = index === null ? undefined : blocks[index]
  const inStagedScope = useIsNativeChatStagedFileInScope(
    block?.path ? stagedScope : null,
    block?.path ?? ''
  )
  const stagedNow = Boolean(block?.path && !block.url?.trim()) && inStagedScope
  const [wasStagedPath, setWasStagedPath] = useState<string | null>(null)
  if (stagedNow && block?.path && wasStagedPath !== block.path) {
    setWasStagedPath(block.path)
  } else if (block === undefined && wasStagedPath !== null) {
    setWasStagedPath(null)
  }
  const stagedExpired = Boolean(block?.path && wasStagedPath === block.path && !stagedNow)
  useEffect(() => {
    if (stagedExpired) {
      onIndexChange(null)
    }
  }, [stagedExpired, onIndexChange])
  const effectiveContext = stagedNow
    ? LOCAL_STAGED_IMAGE_CONTEXT
    : stagedExpired
      ? null
      : runtimeContext
  const read = useTranscriptImageSrc(block, effectiveContext, block !== undefined && !stagedExpired)
  // The read keeps the last image's source until the next one's loads: never show it under this name.
  const [left, setLeft] = useState<{ index: number; src: string | undefined } | null>(null)
  const displaySrc =
    left?.index === index && left.src === read.displaySrc ? undefined : read.displaySrc
  const label = block ? nativeChatImageLabel(block) : ''
  const step = (by: number) => {
    if (index === null || blocks.length < 2) {
      return undefined
    }
    const to = index + by
    return to < 0 || to >= blocks.length
      ? null
      : () => {
          setLeft({ index: to, src: read.displaySrc })
          onIndexChange(to)
        }
  }
  return (
    <PanZoomImageDialog
      open={block !== undefined}
      onOpenChange={(open) => !open && onIndexChange(null)}
      src={displaySrc ?? null}
      title={label}
      showTitle
      onPrevious={step(-1)}
      onNext={step(1)}
      onInteractOutside={keepPreviewOpenForChatMenu}
      data-native-chat-copy-image-src={copyableNativeChatImageSrc(displaySrc)}
      fallback={<ImageLabelChip label={label} />}
    />
  )
}

/** An attachment the gallery can show again later, read the same way its tile reads it. */
function galleryAttachment(
  block: ImageRef,
  runtimeContext: RuntimeFileOperationArgs | null | undefined,
  loadedRemoteUrls: ReadonlySet<string>
): NativeChatGalleryImage | null {
  const source = block.url?.trim() || block.path
  const label = nativeChatImageLabel(block)
  if (!source) {
    return null
  }
  const remote = classifyRemoteImageRefBlock(block)
  if (
    remote &&
    (remote.kind === 'http' ||
      (!loadedRemoteUrls.has(remote.url) && !isApprovedRemoteChatImageUrl(remote.url)))
  ) {
    return null
  }
  if (remote) {
    return { title: label, label, source: { kind: 'url', url: remote.url } }
  }
  if (renderableImageSource(source)) {
    return { title: label, label, source: { kind: 'url', url: source } }
  }
  return runtimeContext
    ? {
        title: label,
        label,
        source: {
          kind: 'local',
          rawSrc: source,
          filePath: block.path ?? source,
          connectionId: runtimeContext.connectionId,
          runtimeContext,
          access: TRANSCRIPT_IMAGE_ACCESS
        }
      }
    : null
}

export function NativeChatImageAttachments({
  blocks,
  runtimeContext,
  stagedScope,
  enablePreview: enablePreviewProp,
  className
}: {
  blocks: NativeChatBlock[]
  runtimeContext?: RuntimeFileOperationArgs | null
  stagedScope?: string | null
  /** Callers without an image owner get label-only chips. */
  enablePreview?: boolean
  className?: string
}): React.JSX.Element | null {
  const enablePreview = enablePreviewProp ?? runtimeContext !== undefined
  const t = useTranslate()
  const [viewing, setViewing] = useState<number | null>(null)
  const [loadedRemoteUrls, setLoadedRemoteUrls] = useState<ReadonlySet<string>>(() => new Set())
  const markRemoteLoaded = (url: string): void => {
    setLoadedRemoteUrls((current) => (current.has(url) ? current : new Set([...current, url])))
  }
  const images = blocks.filter((block) => block.type === 'image-ref')
  const isImageViewable = (block: ImageRef): boolean => {
    const remote = classifyRemoteImageRefBlock(block)
    return (
      !remote ||
      (remote.kind === 'https' &&
        (loadedRemoteUrls.has(remote.url) || isApprovedRemoteChatImageUrl(remote.url)))
    )
  }
  const viewableImages = images.filter(isImageViewable)
  const group = useRef<HTMLDivElement>(null)
  const galleryMessageId = useContext(NativeChatGalleryMessageContext)
  const contextOf = useStagedImageContexts(images, runtimeContext, stagedScope)
  // Only images a tile can show join, so a label chip never becomes a step.
  const shown = enablePreview
    ? images.flatMap((block) => {
        const image = galleryAttachment(block, contextOf(block), loadedRemoteUrls)
        return image ? [{ block, image }] : []
      })
    : []
  const gallery = useNativeChatGalleryRecord(
    group,
    galleryMessageId && shown.length > 0
      ? {
          kind: 'group',
          messageId: galleryMessageId,
          blocks: shown.map(({ block }) => block),
          images: shown.map(({ image }) => image)
        }
      : null
  )
  if (images.length === 0) {
    return null
  }
  const imageKeyCounts = new Map<string, number>()
  if (!enablePreview) {
    return (
      <div className={cn('mb-2 flex flex-wrap gap-1.5', className)}>
        {images.map((image) => {
          const label =
            image.alt ??
            image.path ??
            image.url ??
            t('components.native-chat.transcript.imageFallback', 'Image')
          const imageKeyBase = `${label}-${image.url ?? ''}-${image.path ?? ''}`
          const occurrence = imageKeyCounts.get(imageKeyBase) ?? 0
          imageKeyCounts.set(imageKeyBase, occurrence + 1)
          const name =
            image.path && isNativeChatPastedImagePath(image.path)
              ? t('components.native-chat.composer.pastedImageLabel', 'Pasted image')
              : image.path
                ? basename(image.path)
                : label
          return (
            <TextTooltip key={`${imageKeyBase}-${occurrence}`} text={label}>
              <div className="flex max-w-full items-center gap-1.5 rounded-md border border-border bg-chat-canvas px-2 py-1 text-xs text-chat-foreground-faint">
                <ImageIcon className="size-3.5 shrink-0" />
                <span className="truncate">{name}</span>
              </div>
            </TextTooltip>
          )
        })}
      </div>
    )
  }
  return (
    <div
      ref={group}
      data-native-chat-gallery-item={gallery ? '' : undefined}
      className={cn('mb-2 flex flex-wrap gap-1.5', className)}
    >
      {images.map((image) => {
        const label =
          image.alt ??
          image.path ??
          image.url ??
          t('components.native-chat.transcript.imageFallback', 'Image')
        const imageKeyBase = `${label}-${image.url ?? ''}-${image.path ?? ''}`
        const occurrence = imageKeyCounts.get(imageKeyBase) ?? 0
        imageKeyCounts.set(imageKeyBase, occurrence + 1)
        const imageContext = contextOf(image)
        const identity = transcriptImageIdentity(image, imageContext)
        const remote = classifyRemoteImageRefBlock(image)
        return (
          <NativeChatImageTile
            key={`${imageKeyBase}-${identity}-${occurrence}`}
            block={image}
            runtimeContext={imageContext}
            stagedScope={stagedScope}
            remoteLoaded={
              remote
                ? loadedRemoteUrls.has(remote.url) || isApprovedRemoteChatImageUrl(remote.url)
                : false
            }
            onRemoteImageLoaded={markRemoteLoaded}
            onOpen={() => {
              if (!(group.current && gallery?.tryOpen(group.current, image))) {
                const viewableIndex = viewableImages.indexOf(image)
                if (viewableIndex !== -1) {
                  setViewing(viewableIndex)
                }
              }
            }}
          />
        )
      })}
      <NativeChatImageViewer
        blocks={viewableImages}
        index={viewing}
        onIndexChange={setViewing}
        runtimeContext={contextOf(viewing === null ? undefined : viewableImages[viewing])}
        stagedScope={stagedScope}
      />
    </div>
  )
}
